import { eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { auth } from '@/auth'
import { isAdminOrOperations } from '@/lib/auth-utils'
import { calendarEvents, db, leaveRequests } from '@/lib/db'
import { removeLinkedGoogleEvents, syncLinkedGoogleEvents } from '@/lib/google-calendar'
import { MAX_LEAVE_DAYS, undoLeaveOfEvent, updateLeaveOfEvent } from '@/lib/leave-requests'
import { isLeaveType } from '@/lib/leave-types'
import { isValidYmd, listYmd } from '@/lib/user-capacity'

import { parseEventBody } from '../route'

type Ctx = { params: Promise<{ id: string }> }

async function gate() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isAdminOrOperations((session.user as { role?: string }).role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  return null
}

/** The leave behind a calendar entry (null for any other entry), so the edit form can show the kind of leave. */
export async function GET(_request: Request, ctx: Ctx) {
  const denied = await gate()
  if (denied) return denied
  const [linked] = await db.select({ leave_type: leaveRequests.leaveType, reason: leaveRequests.reason }).from(leaveRequests).where(eq(leaveRequests.calendarEventId, (await ctx.params).id)).limit(1)
  return NextResponse.json({ leave: linked ?? null })
}

export async function PATCH(request: Request, ctx: Ctx) {
  const denied = await gate()
  if (denied) return denied
  const { id } = await ctx.params
  const [cur] = await db.select().from(calendarEvents).where(eq(calendarEvents.id, id)).limit(1)
  if (!cur) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const [linked] = await db.select({ id: leaveRequests.id }).from(leaveRequests).where(eq(leaveRequests.calendarEventId, id)).limit(1)
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  if (linked) {
    const { leave_type: kind, start_date: from, end_date: to } = body
    if (!isLeaveType(kind)) return NextResponse.json({ error: 'Choose the kind of leave' }, { status: 400 })
    if (!isValidYmd(from) || !isValidYmd(to) || to < from) return NextResponse.json({ error: 'Choose the first and the last day' }, { status: 400 })
    if (listYmd(from, to).length > MAX_LEAVE_DAYS) return NextResponse.json({ error: `Leave can be at most ${MAX_LEAVE_DAYS} days in one entry` }, { status: 400 })
    const session = await auth()
    const failed = await updateLeaveOfEvent(id, { leaveType: kind, startDate: from, endDate: to, reason: String(body.notes ?? '').trim().slice(0, 2000) }, session!.user!.id!)
    if (failed) return NextResponse.json({ error: failed.error }, { status: failed.status })
    await syncLinkedGoogleEvents(id).catch(() => {})
    return NextResponse.json({ ok: true })
  }
  const parsed = parseEventBody(body, false)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const end = parsed.values.endDate ?? cur.endDate
  const start = parsed.values.startDate ?? cur.startDate
  if (end < start) return NextResponse.json({ error: 'The end date is before the start date' }, { status: 400 })
  await db.update(calendarEvents).set(parsed.values).where(eq(calendarEvents.id, id))
  // Google Calendars the entry was sent to get the new version.
  await syncLinkedGoogleEvents(id).catch(() => {})
  return NextResponse.json({ ok: true })
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const denied = await gate()
  if (denied) return denied
  const { id } = await ctx.params
  // Remove it from the Google Calendars it was sent to before the links disappear with the entry.
  await removeLinkedGoogleEvents(id).catch(() => {})
  const session = await auth()
  await undoLeaveOfEvent(id, session!.user!.id!)
  await db.delete(calendarEvents).where(eq(calendarEvents.id, id))
  return NextResponse.json({ ok: true })
}
