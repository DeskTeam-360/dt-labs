import { and, desc, eq, inArray, or } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { auth } from '@/auth'
import { db, leaveRequests, users } from '@/lib/db'
import { APPROVER_ROLES, checkLeaveRange, emailApproverNewRequest, findLeaveOverlaps } from '@/lib/leave-requests'

export const dynamic = 'force-dynamic'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

async function staff() {
  const session = await auth()
  if (!session?.user?.id) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  const role = ((session.user as { role?: string }).role ?? '').toLowerCase()
  if (role === 'customer') return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { id: session.user.id, role }
}

/**
 * GET /api/leave-requests - the requests you made, and (administrators, operations, managers) the ones asked of you; administrators see all of them.
 * ?status=pending narrows the list.
 */
export async function GET(request: Request) {
  const me = await staff()
  if (me.error) return me.error
  const status = new URL(request.url).searchParams.get('status')
  const mine = eq(leaveRequests.userId, me.id)
  const asked = me.role === 'admin' ? undefined : eq(leaveRequests.approverId, me.id)
  const canDecide = (APPROVER_ROLES as readonly string[]).includes(me.role)
  const scope = canDecide ? (asked ? or(mine, asked) : undefined) : mine
  const where = and(scope, status ? eq(leaveRequests.status, status) : undefined)
  const rows = await db.select().from(leaveRequests).where(where).orderBy(desc(leaveRequests.createdAt)).limit(200)
  const ids = [...new Set(rows.flatMap((r) => [r.userId, r.approverId, r.decidedBy].filter(Boolean) as string[]))]
  const names = new Map<string, string>()
  if (ids.length) for (const u of await db.select({ id: users.id, fullName: users.fullName, email: users.email }).from(users).where(inArray(users.id, ids))) names.set(u.id, u.fullName || u.email)
  return NextResponse.json({
    data: rows.map((r) => ({
      id: r.id,
      user_id: r.userId,
      requester: r.fullName,
      employee_id: r.employeeId,
      personal_email: r.personalEmail,
      start_date: r.startDate,
      end_date: r.endDate,
      reason: r.reason,
      approver_id: r.approverId,
      approver: names.get(r.approverId) ?? '',
      status: r.status,
      decided_by: r.decidedBy ? (names.get(r.decidedBy) ?? '') : null,
      decided_at: r.decidedAt ? new Date(r.decidedAt).toISOString() : null,
      decision_note: r.decisionNote,
      created_at: new Date(r.createdAt).toISOString(),
      mine: r.userId === me.id,
      can_decide: canDecide && r.status === 'pending' && r.userId !== me.id && (me.role === 'admin' || r.approverId === me.id),
    })),
  })
}

/** POST /api/leave-requests { employee_id, full_name, personal_email, from, to, reason, approver_id, confirmed } - ask an administrator or manager for leave. */
export async function POST(request: Request) {
  const me = await staff()
  if (me.error) return me.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>

  const employeeId = String(b.employee_id ?? '').trim().slice(0, 50)
  const fullName = String(b.full_name ?? '').trim().slice(0, 255)
  const personalEmail = String(b.personal_email ?? '').trim().slice(0, 255)
  const reason = String(b.reason ?? '').trim().slice(0, 5000)
  if (!employeeId) return NextResponse.json({ error: 'Fill in your employee ID' }, { status: 400 })
  if (!fullName) return NextResponse.json({ error: 'Fill in your name' }, { status: 400 })
  if (!EMAIL.test(personalEmail)) return NextResponse.json({ error: 'Fill in a valid personal email address' }, { status: 400 })
  if (!reason) return NextResponse.json({ error: 'Give a reason' }, { status: 400 })
  if (b.confirmed !== true) return NextResponse.json({ error: 'Confirm that you checked the calendar' }, { status: 400 })
  const range = checkLeaveRange(b.from, b.to)
  if ('error' in range) return NextResponse.json({ error: range.error }, { status: 400 })

  const approverId = String(b.approver_id ?? '')
  if (approverId === me.id) return NextResponse.json({ error: 'You cannot send a request to yourself' }, { status: 400 })
  const [approver] = await db.select({ id: users.id, fullName: users.fullName, email: users.email, role: users.role, status: users.status }).from(users).where(eq(users.id, approverId)).limit(1)
  if (!approver || !(APPROVER_ROLES as readonly string[]).includes((approver.role ?? '').toLowerCase()) || (approver.status ?? 'active') !== 'active') {
    return NextResponse.json({ error: 'Choose who to send the request to' }, { status: 400 })
  }

  const [row] = await db
    .insert(leaveRequests)
    .values({ userId: me.id, employeeId, fullName, personalEmail, startDate: range.from, endDate: range.to, reason, approverId: approver.id })
    .returning({ id: leaveRequests.id })

  // The request is saved; the email must not undo it.
  try {
    const overlaps = await findLeaveOverlaps(range.from, range.to, me.id)
    await emailApproverNewRequest({ email: approver.email, name: approver.fullName || approver.email }, { id: row.id, fullName, startDate: range.from, endDate: range.to, reason }, overlaps)
  } catch (e) {
    console.error('[leave] email to approver:', e)
  }
  return NextResponse.json({ id: row.id }, { status: 201 })
}
