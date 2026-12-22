import { and, desc, eq, gte, inArray, lte } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { auth } from '@/auth'
import { db, leaveRequests, users } from '@/lib/db'
import { applyApprovedLeave, checkLeaveRange, emailApproverNewRequest, findLeaveOverlaps, isLeaveManager, loadApprovers } from '@/lib/leave-requests'
import { createLeaveTicket } from '@/lib/leave-ticket'
import { isLeaveType, leaveLabel } from '@/lib/leave-types'

export const dynamic = 'force-dynamic'

async function staff() {
  const session = await auth()
  if (!session?.user?.id) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  const role = ((session.user as { role?: string }).role ?? '').toLowerCase()
  if (!role || role === 'customer') return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { id: session.user.id, role }
}

/** GET /api/leave-requests?status= - every request, for administrators and operations (HR). */
export async function GET(request: Request) {
  const me = await staff()
  if (me.error) return me.error
  const sp = new URL(request.url).searchParams
  // ?mine=1: your own requests, for every team member.
  const mine = sp.get('mine') === '1'
  if (!mine && !isLeaveManager(me.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const status = sp.get('status')
  const rows = await db.select().from(leaveRequests).where(and(status ? eq(leaveRequests.status, status) : undefined, mine ? eq(leaveRequests.userId, me.id) : undefined)).orderBy(desc(leaveRequests.createdAt)).limit(300)
  const ids = [...new Set(rows.flatMap((r) => [r.userId, r.decidedBy].filter(Boolean) as string[]))]
  const names = new Map<string, string>()
  if (ids.length) for (const u of await db.select({ id: users.id, fullName: users.fullName, email: users.email }).from(users).where(inArray(users.id, ids))) names.set(u.id, u.fullName || u.email)
  return NextResponse.json({
    data: rows.map((r) => ({
      id: r.id,
      user_id: r.userId,
      requester: names.get(r.userId) ?? '',
      leave_type: r.leaveType,
      start_date: r.startDate,
      end_date: r.endDate,
      reason: r.reason,
      status: r.status,
      decided_by: r.decidedBy ? (names.get(r.decidedBy) ?? '') : null,
      decision_note: r.decisionNote,
      created_at: new Date(r.createdAt).toISOString(),
      can_decide: r.status === 'pending' && r.userId !== me.id,
    })),
  })
}

/**
 * POST /api/leave-requests { leave_type, from, to, reason, user_id? }
 * Staff ask for their own leave (reason required) and wait. Administrators and operations may enter it for anyone and it is approved at once.
 */
export async function POST(request: Request) {
  const me = await staff()
  if (me.error) return me.error
  const manager = isLeaveManager(me.role)
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>

  const userId = typeof b.user_id === 'string' && b.user_id ? b.user_id : me.id
  if (userId !== me.id && !manager) return NextResponse.json({ error: 'You can only ask for your own leave' }, { status: 403 })
  if (!isLeaveType(b.leave_type)) return NextResponse.json({ error: 'Choose the kind of leave' }, { status: 400 })
  const reason = String(b.reason ?? '').trim().slice(0, 2000)
  if (!manager && !reason) return NextResponse.json({ error: 'Give a reason' }, { status: 400 })
  const range = checkLeaveRange(b.from, b.to, manager)
  if ('error' in range) return NextResponse.json({ error: range.error }, { status: 400 })

  const [person] = await db.select({ id: users.id, fullName: users.fullName, email: users.email, role: users.role }).from(users).where(eq(users.id, userId)).limit(1)
  if (!person || (person.role ?? '').toLowerCase() === 'customer') return NextResponse.json({ error: 'Choose a team member' }, { status: 400 })

  const [clash] = await db
    .select({ id: leaveRequests.id })
    .from(leaveRequests)
    .where(and(eq(leaveRequests.userId, userId), inArray(leaveRequests.status, ['pending', 'approved']), lte(leaveRequests.startDate, range.to), gte(leaveRequests.endDate, range.from)))
    .limit(1)
  if (clash) return NextResponse.json({ error: 'There is already leave or a waiting request on some of these days' }, { status: 409 })

  const values = { userId, leaveType: b.leave_type, startDate: range.from, endDate: range.to, reason, createdBy: me.id }
  const [row] = await db.insert(leaveRequests).values(values).returning({ id: leaveRequests.id })

  if (manager) {
    try {
      const eventId = await applyApprovedLeave(values, me.id)
      await db.update(leaveRequests).set({ status: 'approved', decidedBy: me.id, decidedAt: new Date(), calendarEventId: eventId }).where(eq(leaveRequests.id, row.id))
    } catch (e) {
      console.error('[leave] apply:', e)
      await db.delete(leaveRequests).where(eq(leaveRequests.id, row.id))
      return NextResponse.json({ error: 'Could not put the leave in the calendar. Nothing was saved; try again.' }, { status: 500 })
    }
    return NextResponse.json({ id: row.id, status: 'approved' }, { status: 201 })
  }

  // The request is saved; telling HR must not undo it.
  try {
    await createLeaveTicket({ id: row.id, userId, fullName: person.fullName || person.email, leaveType: values.leaveType, startDate: range.from, endDate: range.to, reason })
    return NextResponse.json({ id: row.id, status: 'pending' }, { status: 201 })
  } catch (e) {
    console.error('[leave] ticket:', e)
  }
  // Only when the ticket could not be made: an email, so the request is not missed.
  try {
    const overlaps = await findLeaveOverlaps(range.from, range.to, userId)
    for (const a of await loadApprovers(userId)) {
      try {
        await emailApproverNewRequest({ email: a.email, name: a.name }, { id: row.id, fullName: person.fullName || person.email, leaveType: values.leaveType, startDate: range.from, endDate: range.to, reason: reason || leaveLabel(values.leaveType) }, overlaps)
      } catch (e) {
        console.error('[leave] email to approver:', e)
      }
    }
  } catch (e) {
    console.error('[leave] notify:', e)
  }
  return NextResponse.json({ id: row.id, status: 'pending' }, { status: 201 })
}
