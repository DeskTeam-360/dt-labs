import { and, desc, eq, gte } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { apiUnauthorized, getApiUser, isTeamRole } from '@/lib/api-auth'
import { db, qualityReports } from '@/lib/db'
import { addDaysYmd, wibTodayYmd } from '@/lib/user-capacity'

/** Who may write a record on a ticket (only for people who logged time there), see the recap, and cancel their own record. */
export const QUALITY_TICKET_ROLES = ['admin', 'manager'] as const
export const isQualityTicketWriter = (role: string) => (QUALITY_TICKET_ROLES as readonly string[]).includes(role)
/** Who may write a record without a ticket. */
export const isQualityAdmin = (role: string) => role === 'admin'
/** Who may see the recap and the list. */
export const canSeeQuality = (role: string) => isQualityTicketWriter(role)

/** How many days after a mistake the person is reminded of it when an AI assistant reads a ticket for them. */
export const REMINDER_DAYS = 30
export const MAX_BACK_DAYS = 365

export const QUALITY_CATEGORIES = [
  { value: 'technical', label: 'Technical' },
  { value: 'late', label: 'Late' },
  { value: 'non_technical', label: 'Non-technical' },
  { value: 'other', label: 'Other' },
] as const
export const isQualityCategory = (v: unknown): v is (typeof QUALITY_CATEGORIES)[number]['value'] => QUALITY_CATEGORIES.some((c) => c.value === v)

export const severityLabel = (n: number) => (n <= 3 ? 'light' : n <= 6 ? 'medium' : 'heavy')

/** The caller (session, or API key with `quality:read`) when they may see quality records; otherwise the answer to send back. */
export async function qualityCaller(request: Request) {
  const me = await getApiUser(request, 'quality:read')
  if (!me) return { error: apiUnauthorized(request) }
  if (!isTeamRole(me.role) || !canSeeQuality(me.role)) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { me }
}

/**
 * The person's own mistakes of the last 30 days, for the answer of a ticket read through the API (MCP), so the same mistake is not repeated.
 * Null when there is nothing to remind them of.
 */
export async function qualityReminders(userId: string) {
  const since = addDaysYmd(wibTodayYmd(), -REMINDER_DAYS)
  const rows = await db
    .select({ date: qualityReports.incidentDate, severity: qualityReports.severity, reason: qualityReports.reason, category: qualityReports.category, ticketId: qualityReports.ticketId })
    .from(qualityReports)
    .where(and(eq(qualityReports.userId, userId), eq(qualityReports.status, 'active'), gte(qualityReports.incidentDate, since)))
    .orderBy(desc(qualityReports.incidentDate))
    .limit(10)
  if (rows.length === 0) return null
  return {
    message: `You (the key owner) made ${rows.length} recorded quality mistake(s) in the last ${REMINDER_DAYS} days. Read them and make sure this work does not repeat them. Mention to the user which of them apply to this ticket.`,
    items: rows.map((r) => ({ incident_date: r.date, severity: r.severity, severity_label: severityLabel(r.severity), ticket_id: r.ticketId, category: r.category, reason: r.reason })),
  }
}
