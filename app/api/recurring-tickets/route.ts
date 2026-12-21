import { and, asc, desc, eq, isNull, lte } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'

import { auth } from '@/auth'
import { isAdminOrManager } from '@/lib/auth-utils'
import { db, recurringTicketRuns, recurringTickets } from '@/lib/db'
import { computeNextRunAt, type Frequency, normalizeDueInDays, normalizeSpecificDates, normalizeYearDates } from '@/lib/recurring-ticket-schedule'
import { cleanPrimary, validSkillIds } from '@/lib/skills'
import {
  DEFAULT_RECURRING_VISIBILITY,
  isTicketVisibilityLevel,
} from '@/lib/ticket-visibility'

function authError() {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
}
function forbiddenError() {
  return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
}

/** GET /api/recurring-tickets — list all rules */
export async function GET(_req: NextRequest) {
  const session = await auth()
  if (!session?.user) return authError()
  const role = (session.user as { role?: string }).role
  if (!isAdminOrManager(role)) return forbiddenError()

  const rows = await db
    .select()
    .from(recurringTickets)
    .orderBy(asc(recurringTickets.createdAt))

  return NextResponse.json({ data: rows })
}

/** POST /api/recurring-tickets — create a new recurring rule */
export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user) return authError()
  const role = (session.user as { role?: string }).role
  if (!isAdminOrManager(role)) return forbiddenError()

  const body = await req.json().catch(() => ({}))
  const {
    title,
    description,
    frequency,
    specific_days,
    specific_date,
    interval_days,
    time_of_day = '08:00',
    timezone = 'UTC',
    start_date,
    end_date,
    ticket_status,
    ticket_priority,
    team_id,
    company_id,

    ticket_type_id,
    contact_user_id,
    assignee_ids,
    tag_ids,
    visibility = DEFAULT_RECURRING_VISIBILITY,
  } = body

  if (!title?.trim()) {
    return NextResponse.json({ error: 'title is required' }, { status: 400 })
  }
  if (!frequency) {
    return NextResponse.json({ error: 'frequency is required' }, { status: 400 })
  }
  if (!start_date) {
    return NextResponse.json({ error: 'start_date is required' }, { status: 400 })
  }
  if (!isTicketVisibilityLevel(visibility)) {
    return NextResponse.json({ error: 'invalid visibility' }, { status: 400 })
  }

  const validFrequencies: Frequency[] = ['daily', 'weekdays', 'weekends', 'specific_days', 'specific_date', 'specific_year_date', 'interval']
  if (!validFrequencies.includes(frequency)) {
    return NextResponse.json({ error: 'invalid frequency' }, { status: 400 })
  }

  // Days of the month (1-31), or dates of the year (month*100+day) in the same column.
  const specificDates =
    frequency === 'specific_date' ? normalizeSpecificDates(specific_date) : frequency === 'specific_year_date' ? normalizeYearDates(specific_date) : []
  if (frequency === 'specific_date' && specificDates.length === 0) {
    return NextResponse.json({ error: 'Select at least one day of the month' }, { status: 400 })
  }
  if (frequency === 'specific_year_date' && specificDates.length === 0) {
    return NextResponse.json({ error: 'Select at least one date of the year' }, { status: 400 })
  }
  const storesDates = frequency === 'specific_date' || frequency === 'specific_year_date'

  const schedule = {
    frequency,
    specificDays: specific_days ?? null,
    specificDate: storesDates ? specificDates : null,
    intervalDays: interval_days ?? null,
    timeOfDay: time_of_day,
    timezone,
    startDate: start_date,
    endDate: end_date ?? null,
  }

  const ruleSkillIds = await validSkillIds(body.skill_ids)
  const nextRunAt = computeNextRunAt(schedule, new Date())

  const [row] = await db
    .insert(recurringTickets)
    .values({
      title: title.trim(),
      description: description ?? null,
      frequency,
      specificDays: specific_days ?? null,
      specificDate: storesDates ? specificDates : null,
      intervalDays: interval_days ?? null,
      timeOfDay: time_of_day,
      timezone,
      startDate: start_date,
      endDate: end_date ?? null,
      isActive: true,
      nextRunAt: nextRunAt ?? undefined,
      ticketStatus: ticket_status ?? null,
      ticketPriority: ticket_priority || null,
      dueInDays: normalizeDueInDays(body.due_in_days),
      teamId: team_id ?? null,
      companyId: company_id ?? null,

      ticketTypeId: ticket_type_id ?? null,
      contactUserId: contact_user_id ?? null,
      assigneeIds: Array.isArray(assignee_ids) ? assignee_ids : [],
      tagIds: Array.isArray(tag_ids) ? tag_ids.map(String) : [],
      skillIds: ruleSkillIds,
      primarySkillId: cleanPrimary(ruleSkillIds, body.primary_skill_id),
      visibility,
      createdBy: session.user.id,
    })
    .returning()

  return NextResponse.json({ data: row }, { status: 201 })
}
