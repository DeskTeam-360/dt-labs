import type { RecurringTicketFormValues } from '@/components/content/recurring-tickets/RecurringTicketFormPage'
import type { recurringTickets } from '@/lib/db/schema'
import { localYmd } from '@/lib/recurring-ticket-schedule'

type Rule = typeof recurringTickets.$inferSelect

/** A saved rule as the values of the edit form. */
export function ruleToFormValues(row: Rule): RecurringTicketFormValues {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? null,
    frequency: row.frequency,
    specificDays: row.specificDays,
    specificDate: row.specificDate,
    intervalDays: row.intervalDays ?? null,
    timeOfDay: row.timeOfDay,
    timezone: row.timezone,
    startDate: row.startDate,
    endDate: row.endDate ?? null,
    isActive: row.isActive ?? true,
    lastRunAt: null,
    nextRunAt: null,
    ticketStatus: row.ticketStatus ?? 'open',
    ticketPriority: row.ticketPriority ?? null,
    dueInDays: row.dueInDays ?? null,
    visibility: row.visibility ?? 'team',
    companyId: row.companyId ?? null,
    teamId: row.teamId ?? null,
    ticketTypeId: row.ticketTypeId ?? null,
    contactUserId: row.contactUserId ?? null,
    assigneeIds: row.assigneeIds ?? [],
    tagIds: row.tagIds ?? [],
    skillIds: row.skillIds ?? [],
    primarySkillId: row.primarySkillId ?? null,
  }
}

/**
 * A new, unsaved rule based on an existing one. Company and contact are left empty so the copy can not email the
 * original customer by accident. Dates in the past are moved to today (start) or cleared (end).
 */
export function ruleToDuplicateValues(row: Rule): RecurringTicketFormValues {
  const today = localYmd(new Date(), row.timezone)
  return {
    ...ruleToFormValues(row),
    id: undefined,
    companyId: null,
    contactUserId: null,
    startDate: row.startDate < today ? today : row.startDate,
    endDate: row.endDate && row.endDate >= today ? row.endDate : null,
  }
}
