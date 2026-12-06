import { and, desc, eq, gte, lte, sql } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { db, qualityReports, tickets, ticketTimeTracker, users } from '@/lib/db'
import { isQualityAdmin, isQualityCategory, isQualityTicketWriter, MAX_BACK_DAYS, qualityCaller, severityLabel } from '@/lib/quality-reports'
import { addDaysYmd, isValidYmd, wibTodayYmd } from '@/lib/user-capacity'

export const dynamic = 'force-dynamic'

/**
 * GET /api/quality-reports?user_id=&ticket_id=&from=&to=&status=active|cancelled  (admins and managers; API keys need `quality:read`, admins only)
 * The records (newest mistake first) and a recap per person of the active ones in the same filter.
 */
export async function GET(request: Request) {
  const c = await qualityCaller(request)
  if (c.error) return c.error
  const sp = new URL(request.url).searchParams
  const userId = sp.get('user_id')
  const email = (sp.get('user_email') ?? '').trim().toLowerCase()
  const ticketId = Number(sp.get('ticket_id'))
  const from = sp.get('from')
  const to = sp.get('to')
  const status = sp.get('status')
  const category = sp.get('category')

  let userFilter = userId && /^[0-9a-f-]{36}$/i.test(userId) ? userId : null
  if (!userFilter && email) {
    const [u] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${email}`).limit(1)
    if (!u) return NextResponse.json({ data: [], summary: [] })
    userFilter = u.id
  }
  const conds = [
    userFilter ? eq(qualityReports.userId, userFilter) : undefined,
    Number.isInteger(ticketId) && ticketId > 0 ? eq(qualityReports.ticketId, ticketId) : undefined,
    isValidYmd(from) ? gte(qualityReports.incidentDate, from) : undefined,
    isValidYmd(to) ? lte(qualityReports.incidentDate, to) : undefined,
    isQualityCategory(category) ? eq(qualityReports.category, category) : undefined,
    status === 'active' || status === 'cancelled' ? eq(qualityReports.status, status) : undefined,
  ]
  const rows = await db
    .select({ r: qualityReports, person: users.fullName, personEmail: users.email, ticketTitle: tickets.title })
    .from(qualityReports)
    .innerJoin(users, eq(qualityReports.userId, users.id))
    .leftJoin(tickets, eq(qualityReports.ticketId, tickets.id))
    .where(and(...conds))
    .orderBy(desc(qualityReports.incidentDate), desc(qualityReports.createdAt))
    .limit(1000)

  const nameIds = [...new Set(rows.flatMap((x) => [x.r.createdBy, x.r.cancelledBy]).filter((v): v is string => !!v))]
  const names = new Map<string, string>()
  if (nameIds.length) for (const u of await db.select({ id: users.id, fullName: users.fullName, email: users.email }).from(users)) if (nameIds.includes(u.id)) names.set(u.id, u.fullName || u.email)

  const today = wibTodayYmd()
  const last30 = addDaysYmd(today, -30)
  const by = new Map<string, { user_id: string; name: string; count: number; total: number; max: number; last_date: string; last30: number; cats: Record<string, number> }>()
  for (const x of rows) {
    if (x.r.status !== 'active') continue
    const e = by.get(x.r.userId) ?? { user_id: x.r.userId, name: x.person || x.personEmail, count: 0, total: 0, max: 0, last_date: '', last30: 0, cats: {} }
    e.count += 1
    e.cats[x.r.category] = (e.cats[x.r.category] ?? 0) + 1
    e.total += x.r.severity
    e.max = Math.max(e.max, x.r.severity)
    if (x.r.incidentDate > e.last_date) e.last_date = x.r.incidentDate
    if (x.r.incidentDate >= last30) e.last30 += 1
    by.set(x.r.userId, e)
  }
  return NextResponse.json({
    data: rows.map((x) => ({
      id: x.r.id,
      user_id: x.r.userId,
      person: x.person || x.personEmail,
      ticket_id: x.r.ticketId,
      ticket_title: x.ticketTitle ?? null,
      category: x.r.category,
      severity: x.r.severity,
      severity_label: severityLabel(x.r.severity),
      reason: x.r.reason,
      incident_date: x.r.incidentDate,
      status: x.r.status,
      created_by: x.r.createdBy ? (names.get(x.r.createdBy) ?? '') : null,
      created_at: new Date(x.r.createdAt).toISOString(),
      cancelled_by: x.r.cancelledBy ? (names.get(x.r.cancelledBy) ?? '') : null,
      cancelled_at: x.r.cancelledAt ? new Date(x.r.cancelledAt).toISOString() : null,
      cancel_reason: x.r.cancelReason,
      can_cancel: x.r.status === 'active' && (isQualityAdmin(c.me.role) || x.r.createdBy === c.me.id),
    })),
    summary: [...by.values()].map((e) => ({ user_id: e.user_id, name: e.name, count: e.count, average: Math.round((e.total / e.count) * 10) / 10, max: e.max, last_date: e.last_date, last_30_days: e.last30, by_category: e.cats })).sort((a, b) => b.count - a.count || b.max - a.max),
    can_write_standalone: isQualityAdmin(c.me.role),
  })
}

/** POST /api/quality-reports { user_id, ticket_id?, severity 1-9, category?, reason, incident_date } - on a ticket: admin or manager, only for people who logged time there; without a ticket: admin only. */
export async function POST(request: Request) {
  const c = await qualityCaller(request)
  if (c.error) return c.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const userId = String(b.user_id ?? '')
  const severity = Number(b.severity)
  const category = b.category === undefined || b.category === null || b.category === '' ? 'technical' : b.category
  const reason = String(b.reason ?? '').trim().slice(0, 2000)
  const date = b.incident_date
  const ticketId = b.ticket_id === undefined || b.ticket_id === null || b.ticket_id === '' ? null : Number(b.ticket_id)

  if (!/^[0-9a-f-]{36}$/i.test(userId)) return NextResponse.json({ error: 'Choose the person' }, { status: 400 })
  if (!Number.isInteger(severity) || severity < 1 || severity > 9) return NextResponse.json({ error: 'Severity is a whole number from 1 (light) to 9 (heavy)' }, { status: 400 })
  if (!isQualityCategory(category)) return NextResponse.json({ error: 'category must be technical, late, non_technical or other' }, { status: 400 })
  if (reason.length < 3) return NextResponse.json({ error: 'Give a reason' }, { status: 400 })
  if (!isValidYmd(date)) return NextResponse.json({ error: 'Choose the day it happened' }, { status: 400 })
  const today = wibTodayYmd()
  if (date > today) return NextResponse.json({ error: 'The day cannot be in the future' }, { status: 400 })
  if (date < addDaysYmd(today, -MAX_BACK_DAYS)) return NextResponse.json({ error: `The day cannot be more than ${MAX_BACK_DAYS} days ago` }, { status: 400 })

  const [person] = await db.select({ id: users.id, role: users.role, status: users.status }).from(users).where(eq(users.id, userId)).limit(1)
  if (!person || (person.role ?? '').toLowerCase() === 'customer' || (person.status && person.status !== 'active')) return NextResponse.json({ error: 'Choose an active team member' }, { status: 400 })

  if (ticketId !== null) {
    if (!isQualityTicketWriter(c.me.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    if (!Number.isInteger(ticketId) || ticketId <= 0) return NextResponse.json({ error: 'Invalid ticket number' }, { status: 400 })
    const [t] = await db.select({ id: tickets.id }).from(tickets).where(eq(tickets.id, ticketId)).limit(1)
    if (!t) return NextResponse.json({ error: 'Ticket not found' }, { status: 404 })
    const [logged] = await db.select({ id: ticketTimeTracker.id }).from(ticketTimeTracker).where(and(eq(ticketTimeTracker.ticketId, ticketId), eq(ticketTimeTracker.userId, userId))).limit(1)
    if (!logged) return NextResponse.json({ error: 'This person did not log time on this ticket' }, { status: 400 })
  } else if (!isQualityAdmin(c.me.role)) {
    return NextResponse.json({ error: 'Only an administrator can write a record without a ticket' }, { status: 403 })
  }

  const [row] = await db.insert(qualityReports).values({ userId, ticketId, severity, category, reason, incidentDate: date, createdBy: c.me.id }).returning({ id: qualityReports.id })
  return NextResponse.json({ id: row.id }, { status: 201 })
}
