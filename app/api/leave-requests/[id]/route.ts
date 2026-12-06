import { and, eq, inArray, sql } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { auth } from '@/auth'
import { db, leaveRequests, users } from '@/lib/db'
import { applyApprovedLeave, emailRequesterDecision } from '@/lib/leave-requests'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/**
 * PATCH /api/leave-requests/{id} { action: 'approve' | 'reject' | 'cancel', note? }
 * Only the people it was sent to approve or rejects a pending request; approving puts the leave in the team calendar and in team availability.
 * The person who asked can cancel their own pending request.
 */
export async function PATCH(request: Request, ctx: Ctx) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const meId = session.user.id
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
  if (req.approverId !== meId && !(req.approverIds ?? []).includes(meId)) return NextResponse.json({ error: 'This request was sent to someone else' }, { status: 403 })
  if (action === 'reject' && !note) return NextResponse.json({ error: 'Give a short reason for the rejection' }, { status: 400 })

  const approved = action === 'approve'
  const needed = req.approverIds?.length ? req.approverIds : [req.approverId]
  // Sent to several people: every one of them has to approve. Save this approval first; the leave is applied with the last one.
  if (approved) {
    const [saved] = await db
      .update(leaveRequests)
      .set({ approvedBy: sql`array_append(${leaveRequests.approvedBy}, ${meId}::uuid)` })
      .where(and(eq(leaveRequests.id, id), eq(leaveRequests.status, 'pending'), sql`NOT (${meId}::uuid = ANY(${leaveRequests.approvedBy}))`))
      .returning({ approvedBy: leaveRequests.approvedBy })
    if (!saved) return NextResponse.json({ error: 'You already approved this request, or it was just decided' }, { status: 409 })
    const waiting = needed.filter((i) => !saved.approvedBy.includes(i))
    if (waiting.length > 0) {
      const rows = await db.select({ fullName: users.fullName, email: users.email }).from(users).where(inArray(users.id, waiting))
      return NextResponse.json({ ok: true, status: 'pending', waiting_for: rows.map((u) => u.fullName || u.email) })
    }
  }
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
      await db
        .update(leaveRequests)
        .set({ status: 'pending', decidedBy: null, decidedAt: null, decisionNote: null, approvedBy: sql`array_remove(${leaveRequests.approvedBy}, ${meId}::uuid)` })
        .where(eq(leaveRequests.id, id))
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
