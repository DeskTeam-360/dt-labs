import { and, eq, inArray, isNull, ne, or } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { db, ticketTimeTracker, users } from '@/lib/db'
import { isQualityAdmin, qualityCaller } from '@/lib/quality-reports'

export const dynamic = 'force-dynamic'

/** GET /api/quality-reports/ticket-users?ticket_id= - the people who logged time on this ticket: the only ones a record on the ticket can be about. Without ticket_id (administrators): all active team members. */
export async function GET(request: Request) {
  const c = await qualityCaller(request)
  if (c.error) return c.error
  const raw = new URL(request.url).searchParams.get('ticket_id')
  if (!raw) {
    // No ticket: every active team member, for an administrator writing a record from the settings page.
    if (!isQualityAdmin(c.me.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    const all = await db.select({ id: users.id, fullName: users.fullName, email: users.email }).from(users).where(and(ne(users.role, 'customer'), or(eq(users.status, 'active'), isNull(users.status))))
    return NextResponse.json({ data: all.map((u) => ({ id: u.id, name: u.fullName || u.email })).sort((a, b) => a.name.localeCompare(b.name)) })
  }
  const ticketId = Number(raw)
  if (!Number.isInteger(ticketId) || ticketId <= 0) return NextResponse.json({ error: 'Invalid ticket number' }, { status: 400 })
  const ids = [...new Set((await db.select({ u: ticketTimeTracker.userId }).from(ticketTimeTracker).where(eq(ticketTimeTracker.ticketId, ticketId))).map((r) => r.u))]
  const rows = ids.length ? await db.select({ id: users.id, fullName: users.fullName, email: users.email }).from(users).where(inArray(users.id, ids)) : []
  return NextResponse.json({ data: rows.map((u) => ({ id: u.id, name: u.fullName || u.email })).sort((a, b) => a.name.localeCompare(b.name)) })
}
