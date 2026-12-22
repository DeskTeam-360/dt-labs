import { and, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { auth } from '@/auth'
import { db, leaveRequests, users } from '@/lib/db'
import { applyApprovedLeave, emailRequesterDecision, isLeaveManager } from '@/lib/leave-requests'
import { closeLeaveTicket } from '@/lib/leave-ticket'

export const dynamic = 'force-dynamic'

/**
 * PATCH /api/leave-requests/{id} { action: 'approve' | 'reject' | 'cancel', note? }
 * An administrator or operations (HR) person approves or rejects a waiting request. The person who asked can cancel it while it waits.
 */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const meId = session.user.id
  const role = ((session.user as { role?: string }).role ?? '').toLowerCase()
  const { id } = await ctx.params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

  const b = (await request.json().catch(() => ({}))) as { action?: unknown; note?: unknown }
  const action = String(b.action ?? '')
  if (!['approve', 'reject', 'cancel'].includes(action)) return NextResponse.json({ error: 'action must be approve, reject or cancel' }, { status: 400 })
  const note = String(b.note ?? '').trim().slice(0, 2000) || null

  const [req] = await db.select().from(leaveRequests).where(eq(leaveRequests.id, id)).limit(1)
  if (!req) return NextResponse.json({ error: 'Request not found' }, { status: 404 })
  if (req.status !== 'pending') return NextResponse.json({ error: `This request was already ${req.status}` }, { status: 409 })

  if (action === 'cancel') {
    if (req.userId !== meId) return NextResponse.json({ error: 'Only the person who asked can cancel' }, { status: 403 })
    const [gone] = await db
      .update(leaveRequests)
      .set({ status: 'cancelled', decidedBy: meId, decidedAt: new Date() })
      .where(and(eq(leaveRequests.id, id), eq(leaveRequests.status, 'pending')))
      .returning({ id: leaveRequests.id })
    if (!gone) return NextResponse.json({ error: 'This request was just decided' }, { status: 409 })
    await closeLeaveTicket(req.ticketId, 'cancelled', meId)
    return NextResponse.json({ ok: true, status: 'cancelled' })
  }

  if (!isLeaveManager(role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (req.userId === meId) return NextResponse.json({ error: 'You cannot decide your own request' }, { status: 403 })
  if (action === 'reject' && !note) return NextResponse.json({ error: 'Give a short reason for the rejection' }, { status: 400 })

  const approved = action === 'approve'
  // Claim the decision first so two clicks cannot approve twice.
  const [claimed] = await db
    .update(leaveRequests)
    .set({ status: approved ? 'approved' : 'rejected', decidedBy: meId, decidedAt: new Date(), decisionNote: note })
    .where(and(eq(leaveRequests.id, id), eq(leaveRequests.status, 'pending')))
    .returning({ id: leaveRequests.id })
  if (!claimed) return NextResponse.json({ error: 'This request was just decided' }, { status: 409 })

  if (approved) {
    try {
      const eventId = await applyApprovedLeave(req, meId)
      await db.update(leaveRequests).set({ calendarEventId: eventId }).where(eq(leaveRequests.id, id))
    } catch (e) {
      console.error('[leave] apply:', e)
      // Not applied: put it back so it can be approved again instead of being approved on paper only.
      await db.update(leaveRequests).set({ status: 'pending', decidedBy: null, decidedAt: null, decisionNote: null }).where(eq(leaveRequests.id, id))
      return NextResponse.json({ error: 'Could not put the leave in the calendar. Nothing was changed; try again.' }, { status: 500 })
    }
  }

  await closeLeaveTicket(req.ticketId, approved ? 'approved' : 'rejected', meId)

  try {
    const [asker] = await db.select({ fullName: users.fullName, email: users.email }).from(users).where(eq(users.id, req.userId)).limit(1)
    const [me] = await db.select({ fullName: users.fullName, email: users.email }).from(users).where(eq(users.id, meId)).limit(1)
    if (asker) await emailRequesterDecision([asker.email], { fullName: asker.fullName || asker.email, startDate: req.startDate, endDate: req.endDate }, approved, me?.fullName || me?.email || 'HR', note)
  } catch (e) {
    console.error('[leave] email to requester:', e)
  }
  return NextResponse.json({ ok: true, status: approved ? 'approved' : 'rejected' })
}
