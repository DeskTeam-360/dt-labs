import { and, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { auth } from '@/auth'
import { db, leaveRequests, users } from '@/lib/db'
import { applyApprovedLeave, emailRequesterDecision } from '@/lib/leave-requests'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/**
 * PATCH /api/leave-requests/{id} { action: 'approve' | 'reject' | 'cancel', note? }
 * The person asked (or an administrator) approves or rejects a pending request; approving puts the leave in the team calendar and in team availability.
 * The person who asked can cancel their own pending request.
 */
export async function PATCH(request: Request, ctx: Ctx) {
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
    await db.update(leaveRequests).set({ status: 'cancelled', decidedBy: meId, decidedAt: new Date() }).where(and(eq(leaveRequests.id, id), eq(leaveRequests.status, 'pending')))
    return NextResponse.json({ ok: true, status: 'cancelled' })
  }

  if (req.userId === meId) return NextResponse.json({ error: 'You cannot decide your own request' }, { status: 403 })
  if (role !== 'admin' && req.approverId !== meId && !(req.approverIds ?? []).includes(meId)) return NextResponse.json({ error: 'This request was sent to someone else' }, { status: 403 })
  if (action === 'reject' && !note) return NextResponse.json({ error: 'Give a short reason for the rejection' }, { status: 400 })

  const approved = action === 'approve'
  // Claim the decision first so two clicks cannot approve twice.
  const [claimed] = await db
    .update(leaveRequests)
    .set({ status: approved ? 'approved' : 'rejected', decidedBy: meId, decidedAt: new Date(), decisionNote: note })
    .where(and(eq(leaveRequests.id, id), eq(leaveRequests.status, 'pending')))
    .returning({ id: leaveRequests.id })
  if (!claimed) return NextResponse.json({ error: 'This request was just decided' }, { status: 409 })

  let eventId: string | null = null
  if (approved) {
    try {
      eventId = await applyApprovedLeave(req, meId)
      await db.update(leaveRequests).set({ calendarEventId: eventId }).where(eq(leaveRequests.id, id))
    } catch (e) {
      console.error('[leave] apply:', e)
      // Not applied: put it back so it can be approved again instead of being approved on paper only.
      await db.update(leaveRequests).set({ status: 'pending', decidedBy: null, decidedAt: null, decisionNote: null }).where(eq(leaveRequests.id, id))
      return NextResponse.json({ error: 'Could not put the leave in the calendar. Nothing was changed; try again.' }, { status: 500 })
    }
  }

  try {
    const [asker] = await db.select({ email: users.email }).from(users).where(eq(users.id, req.userId)).limit(1)
    const [me] = await db.select({ fullName: users.fullName, email: users.email }).from(users).where(eq(users.id, meId)).limit(1)
    await emailRequesterDecision([asker?.email ?? '', req.personalEmail], req, approved, me?.fullName || me?.email || 'your approver', note)
  } catch (e) {
    console.error('[leave] email to requester:', e)
  }
  return NextResponse.json({ ok: true, status: approved ? 'approved' : 'rejected', calendar_event_id: eventId })
}
