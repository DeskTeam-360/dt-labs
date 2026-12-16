import { and, eq, gte, inArray, lte, ne, or, sql } from 'drizzle-orm'

import { calendarEvents, db, holidays, leaveRequests, userDailyCapacity, users } from '@/lib/db'
import { pushEventsForUser } from '@/lib/google-calendar'
import { leaveLabel } from '@/lib/leave-types'
import { escapeHtml, sendHtmlEmail, siteUrl } from '@/lib/plain-email'
import { addDaysYmd, defaultCapacityFor, isEmployedOn, isValidYmd, listYmd, wibTodayYmd } from '@/lib/user-capacity'

/** Administrators and operations (HR): they decide requests, see them all, and may enter leave for anyone. */
export const APPROVER_ROLES = ['admin', 'operations'] as const
export const isLeaveManager = (role: string) => (APPROVER_ROLES as readonly string[]).includes(role)
/** How far back leave can still be entered (sick days are often written down afterwards). */
const MAX_BACK_DAYS = 31
export const MAX_LEAVE_DAYS = 62

export type LeaveOverlap = { user_id: string; name: string; from: string; to: string; source: 'calendar' | 'availability' | 'request'; pending?: boolean }

/** Checks a requested range: two valid dates, not in the past (WIB), in order, and not longer than a quarter. */
export function checkLeaveRange(from: unknown, to: unknown, manager = false): { error: string } | { from: string; to: string } {
  if (!isValidYmd(from) || !isValidYmd(to)) return { error: 'Choose the first and the last day' }
  if (to < from) return { error: 'The last day is before the first day' }
  // Administrators and HR also write down leave that was taken long ago.
  if (manager && from < '2020-01-01') return { error: 'Leave cannot start before 2020' }
  if (!manager && from < addDaysYmd(wibTodayYmd(), -MAX_BACK_DAYS)) return { error: `Leave cannot start more than ${MAX_BACK_DAYS} days ago` }
  if (listYmd(from, to).length > MAX_LEAVE_DAYS) return { error: `Leave can be at most ${MAX_LEAVE_DAYS} days in one request` }
  return { from, to }
}

/** Collapses consecutive days of one person into ranges. */
function toRanges(days: string[]): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = []
  for (const d of [...days].sort()) {
    const last = out[out.length - 1]
    if (last && addDaysYmd(last.to, 1) === d) last.to = d
    else out.push({ from: d, to: d })
  }
  return out
}

/**
 * Colleagues who are already off in this range: leave in the team calendar, leave or sick days set in team availability, and other people's
 * leave requests that are still waiting. This is a warning for the person asking, never a block.
 */
export async function findLeaveOverlaps(from: string, to: string, excludeUserId: string): Promise<LeaveOverlap[]> {
  const out: LeaveOverlap[] = []
  const names = new Map<string, string>()
  const nameOf = async (ids: string[]) => {
    const need = ids.filter((i) => !names.has(i))
    if (need.length === 0) return
    const rows = await db.select({ id: users.id, fullName: users.fullName, email: users.email }).from(users).where(inArray(users.id, need))
    for (const r of rows) names.set(r.id, r.fullName || r.email)
  }

  const events = await db
    .select({ userId: calendarEvents.userId, start: calendarEvents.startDate, end: calendarEvents.endDate })
    .from(calendarEvents)
    .where(and(eq(calendarEvents.type, 'leave'), lte(calendarEvents.startDate, to), gte(calendarEvents.endDate, from)))
  const ev = events.filter((e) => e.userId && e.userId !== excludeUserId)

  const capacity = await db
    .select({ userId: userDailyCapacity.userId, d: userDailyCapacity.capacityDate })
    .from(userDailyCapacity)
    .where(and(gte(userDailyCapacity.capacityDate, from), lte(userDailyCapacity.capacityDate, to), inArray(userDailyCapacity.reason, ['leave', 'sick']), ne(userDailyCapacity.userId, excludeUserId)))

  const pending = await db
    .select({ userId: leaveRequests.userId, start: leaveRequests.startDate, end: leaveRequests.endDate })
    .from(leaveRequests)
    .where(and(eq(leaveRequests.status, 'pending'), lte(leaveRequests.startDate, to), gte(leaveRequests.endDate, from), ne(leaveRequests.userId, excludeUserId)))

  await nameOf([...new Set([...ev.map((e) => e.userId as string), ...capacity.map((c) => c.userId), ...pending.map((p) => p.userId)])])

  const calendarKeys = new Set<string>()
  for (const e of ev) {
    const f = e.start < from ? from : e.start
    const t = e.end > to ? to : e.end
    calendarKeys.add(`${e.userId}`)
    out.push({ user_id: e.userId as string, name: names.get(e.userId as string) ?? 'Team member', from: f, to: t, source: 'calendar' })
  }
  // Days set in team availability that the calendar does not already show for that person.
  const byUser = new Map<string, string[]>()
  for (const c of capacity) byUser.set(c.userId, [...(byUser.get(c.userId) ?? []), c.d])
  for (const [uid, days] of byUser) {
    if (calendarKeys.has(uid)) continue
    for (const r of toRanges(days)) out.push({ user_id: uid, name: names.get(uid) ?? 'Team member', from: r.from, to: r.to, source: 'availability' })
  }
  for (const p of pending) {
    out.push({ user_id: p.userId, name: names.get(p.userId) ?? 'Team member', from: p.start < from ? from : p.start, to: p.end > to ? to : p.end, source: 'request', pending: true })
  }
  return out.sort((a, b) => a.from.localeCompare(b.from) || a.name.localeCompare(b.name))
}

/** Marks the working days of a range as leave (0 hours) in team availability, the same way an administrator does there. */
async function markLeaveInAvailability(userId: string, from: string, to: string, by: string, reason: 'leave' | 'sick') {
  const [u] = await db.select({ id: users.id, status: users.status, joinedAt: users.joinedAt, leftAt: users.leftAt }).from(users).where(eq(users.id, userId)).limit(1)
  if (!u) return 0
  const holiRows = await db.select({ d: holidays.holidayDate }).from(holidays).where(and(gte(holidays.holidayDate, from), lte(holidays.holidayDate, to)))
  const holi = new Set(holiRows.map((h) => h.d))
  const values: (typeof userDailyCapacity.$inferInsert)[] = []
  for (const d of listYmd(from, to)) {
    if (!isEmployedOn(u, d)) continue
    if (defaultCapacityFor(d, holi).hours === 0) continue // weekends and holidays stay as they are
    values.push({ userId, capacityDate: d, hours: '0', reason, source: 'manual', updatedBy: by, updatedAt: new Date() })
  }
  if (values.length === 0) return 0
  await db
    .insert(userDailyCapacity)
    .values(values)
    .onConflictDoUpdate({
      target: [userDailyCapacity.userId, userDailyCapacity.capacityDate],
      set: { hours: sql`excluded.hours`, reason: sql`excluded.reason`, source: sql`excluded.source`, updatedBy: sql`excluded.updated_by`, updatedAt: sql`excluded.updated_at` },
    })
  return values.length
}

/** An approved request becomes an entry in the team calendar and 0-hour days in team availability. Returns the calendar entry id. */
export async function applyApprovedLeave(req: { userId: string; leaveType: string; startDate: string; endDate: string; reason: string }, approverId: string): Promise<string> {
  const [u] = await db.select({ fullName: users.fullName, email: users.email }).from(users).where(eq(users.id, req.userId)).limit(1)
  const name = u?.fullName || u?.email || 'Team member'
  const [ev] = await db
    .insert(calendarEvents)
    .values({ type: 'leave', title: `${name} - ${leaveLabel(req.leaveType)}`.slice(0, 200), startDate: req.startDate, endDate: req.endDate, userId: req.userId, notes: req.reason.slice(0, 2000) || null, createdBy: approverId })
    .returning({ id: calendarEvents.id })
  try {
    await markLeaveInAvailability(req.userId, req.startDate, req.endDate, approverId, req.leaveType === 'sick' ? 'sick' : 'leave')
  } catch (e) {
    // Do not leave a calendar entry behind for a leave that was not fully applied.
    await db.delete(calendarEvents).where(eq(calendarEvents.id, ev.id))
    throw e
  }
  // Into the person's own Google Calendar too, when they connected one. Never part of the approval.
  try {
    await pushEventsForUser(req.userId, [ev.id])
  } catch (e) {
    console.error('[leave] google push:', e)
  }
  return ev.id
}

/** The calendar entry of an approved leave was removed: give the days back in team availability and mark the request cancelled. */
export async function undoLeaveOfEvent(eventId: string, by: string) {
  const [req] = await db.select().from(leaveRequests).where(eq(leaveRequests.calendarEventId, eventId)).limit(1)
  if (!req) return
  await db
    .delete(userDailyCapacity)
    .where(and(eq(userDailyCapacity.userId, req.userId), gte(userDailyCapacity.capacityDate, req.startDate), lte(userDailyCapacity.capacityDate, req.endDate), inArray(userDailyCapacity.reason, ['leave', 'sick']), eq(userDailyCapacity.source, 'manual')))
  await db.update(leaveRequests).set({ status: 'cancelled', decidedBy: by, decidedAt: new Date(), calendarEventId: null }).where(eq(leaveRequests.id, req.id))
}

/** An approved leave was changed from the calendar: move the request, its calendar entry and its days in team availability. */
export async function updateLeaveOfEvent(eventId: string, next: { leaveType: string; startDate: string; endDate: string; reason: string }, by: string): Promise<{ error: string; status: number } | null> {
  const [req] = await db.select().from(leaveRequests).where(eq(leaveRequests.calendarEventId, eventId)).limit(1)
  if (!req) return { error: 'Leave not found', status: 404 }
  const [clash] = await db
    .select({ id: leaveRequests.id })
    .from(leaveRequests)
    .where(and(ne(leaveRequests.id, req.id), eq(leaveRequests.userId, req.userId), inArray(leaveRequests.status, ['pending', 'approved']), lte(leaveRequests.startDate, next.endDate), gte(leaveRequests.endDate, next.startDate)))
    .limit(1)
  if (clash) return { error: 'This person already has leave or a waiting request on some of these days', status: 409 }
  const [u] = await db.select({ fullName: users.fullName, email: users.email }).from(users).where(eq(users.id, req.userId)).limit(1)
  await db
    .delete(userDailyCapacity)
    .where(and(eq(userDailyCapacity.userId, req.userId), gte(userDailyCapacity.capacityDate, req.startDate), lte(userDailyCapacity.capacityDate, req.endDate), inArray(userDailyCapacity.reason, ['leave', 'sick']), eq(userDailyCapacity.source, 'manual')))
  await markLeaveInAvailability(req.userId, next.startDate, next.endDate, by, next.leaveType === 'sick' ? 'sick' : 'leave')
  await db.update(leaveRequests).set({ leaveType: next.leaveType, startDate: next.startDate, endDate: next.endDate, reason: next.reason }).where(eq(leaveRequests.id, req.id))
  await db
    .update(calendarEvents)
    .set({ title: `${u?.fullName || u?.email || 'Team member'} - ${leaveLabel(next.leaveType)}`.slice(0, 200), startDate: next.startDate, endDate: next.endDate, notes: next.reason || null })
    .where(eq(calendarEvents.id, eventId))
  return null
}

const fmtRange = (a: string, b: string) => (a === b ? a : `${a} to ${b}`)
const SHELL = (inner: string) => `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:14px;color:#1f2430;max-width:560px">${inner}</div>`
const button = (href: string, label: string, color: string) => `<a href="${href}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;padding:9px 18px;border-radius:8px;font-weight:600;margin-right:8px">${label}</a>`

/** To the person asked: who wants which days, why, who else is off, and buttons that open the request in the app (sign-in needed). */
export async function emailApproverNewRequest(approver: { email: string; name: string }, r: { id: string; fullName: string; leaveType: string; startDate: string; endDate: string; reason: string }, overlaps: LeaveOverlap[]) {
  const link = `${siteUrl()}/leave-request?request=${r.id}`
  // One row per colleague, with all of their days together.
  const byPerson = new Map<string, { name: string; days: string[]; pending: boolean }>()
  for (const o of overlaps) {
    const e = byPerson.get(o.user_id) ?? { name: o.name, days: [], pending: true }
    e.days.push(fmtRange(o.from, o.to))
    if (!o.pending) e.pending = false
    byPerson.set(o.user_id, e)
  }
  const cell = 'padding:7px 10px;border-top:1px solid #f5dfb4;vertical-align:top'
  const warn = byPerson.size
    ? `<div style="background:#fff7e6;border:1px solid #ffd591;border-radius:10px;padding:12px 14px;margin:14px 0">` +
      `<div style="font-weight:700;color:#ad6800;margin-bottom:6px">${byPerson.size} ${byPerson.size === 1 ? 'colleague is' : 'colleagues are'} also off in these days</div>` +
      `<table style="border-collapse:collapse;width:100%;font-size:13px">${[...byPerson.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((e) => `<tr><td style="${cell};font-weight:600;white-space:nowrap">${escapeHtml(e.name)}</td><td style="${cell}">${e.days.map(escapeHtml).join('<br>')}${e.pending ? ' <span style="color:#ad6800">(request waiting)</span>' : ''}</td></tr>`)
        .join('')}</table></div>`
    : ''
  await sendHtmlEmail(
    approver.email,
    `${leaveLabel(r.leaveType)} request from ${r.fullName}: ${fmtRange(r.startDate, r.endDate)}`,
    SHELL(
      `<p>Hi ${escapeHtml(approver.name)},</p><p><b>${escapeHtml(r.fullName)}</b> asks for ${escapeHtml(leaveLabel(r.leaveType))} from <b>${escapeHtml(fmtRange(r.startDate, r.endDate))}</b>.</p>` +
        `<p style="white-space:pre-wrap;border-left:3px solid #d0d5dd;padding-left:10px;color:#475467">${escapeHtml(r.reason)}</p>${warn}` +
        `<p>${button(`${link}&action=approve`, 'Approve', '#17803d')}${button(`${link}&action=reject`, 'Reject', '#c0292b')}</p>` +
        `<p style="color:#667085;font-size:12px">The buttons open the request in DeskTeam360; sign in as yourself to decide. Approving adds it to the team calendar and team availability.</p>`
    )
  )
}

/** To the person who asked: approved or rejected, by whom, and the note. Sent to the login address and the personal address. */
export async function emailRequesterDecision(to: string[], r: { fullName: string; startDate: string; endDate: string }, approved: boolean, approverName: string, note: string | null) {
  const addresses = [...new Set(to.map((a) => a.trim().toLowerCase()).filter(Boolean))]
  const body = SHELL(
    `<p>Hi ${escapeHtml(r.fullName)},</p><p>Your leave request for <b>${escapeHtml(fmtRange(r.startDate, r.endDate))}</b> was <b style="color:${approved ? '#17803d' : '#c0292b'}">${approved ? 'approved' : 'rejected'}</b> by ${escapeHtml(approverName)}.</p>` +
      (note ? `<p style="white-space:pre-wrap;border-left:3px solid #d0d5dd;padding-left:10px;color:#475467">${escapeHtml(note)}</p>` : '') +
      (approved ? '<p>It is now in the team calendar and team availability.</p>' : '')
  )
  for (const a of addresses) await sendHtmlEmail(a, `Your leave request was ${approved ? 'approved' : 'rejected'}`, body)
}

/** Active administrators and operations (HR): who is told about a new request. */
export async function loadApprovers(excludeUserId?: string) {
  const rows = await db
    .select({ id: users.id, fullName: users.fullName, email: users.email, role: users.role })
    .from(users)
    .where(and(inArray(users.role, [...APPROVER_ROLES]), or(eq(users.status, 'active'), sql`${users.status} IS NULL`), excludeUserId ? ne(users.id, excludeUserId) : undefined))
  return rows.map((r) => ({ id: r.id, name: r.fullName || r.email, email: r.email, role: r.role })).sort((a, b) => a.name.localeCompare(b.name))
}
