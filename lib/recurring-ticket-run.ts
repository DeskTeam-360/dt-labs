import { and, eq, gte, inArray, isNotNull, lte, sql } from 'drizzle-orm'

import { keepActiveUserIds } from '@/lib/active-users'
import { db, recurringTicketRuns, recurringTickets, tags, ticketAssignees, tickets, ticketTags } from '@/lib/db'
import { notifyTicketUsers } from '@/lib/firebase/ticket-notifications-server'
import { sendRecurringTicketCreatedEmail } from '@/lib/recurring-ticket-email'
import { computeNextRunAt, type Frequency, localYmd } from '@/lib/recurring-ticket-schedule'
import { applyRecurringTicketTemplate } from '@/lib/recurring-ticket-template'
import { applyRecurringRuleSkills } from '@/lib/skills'
import { assignCompanySupportTicketRank, assignCreatorSupportTicketRank, parseCompanyTicketDesiredRank, resolveSupportQueueScope } from '@/lib/ticket-company-priority-order'

type Rule = typeof recurringTickets.$inferSelect

/** A failed scheduled run is tried again after this long, up to MAX_ATTEMPTS times; then the rule waits for its next date. */
const RETRY_MINUTES = 15
const MAX_ATTEMPTS = 3

export type RunMode = 'scheduled' | 'just_run' | 'advance'

function nextRunAfter(rule: Rule, after: Date): Date | null {
  return computeNextRunAt(
    {
      frequency: rule.frequency as Frequency,
      specificDays: rule.specificDays,
      specificDate: rule.specificDate,
      intervalDays: rule.intervalDays,
      timeOfDay: rule.timeOfDay,
      timezone: rule.timezone,
      startDate: rule.startDate,
      endDate: rule.endDate ?? null,
    },
    after
  )
}

/** The run after a scheduled one. Never on the same local day, so a late run is not followed by a second ticket that day. */
function nextScheduledRun(rule: Rule, now: Date): Date | null {
  const next = nextRunAfter(rule, now)
  return next && localYmd(next, rule.timezone) === localYmd(now, rule.timezone) ? nextRunAfter(rule, next) : next
}

/**
 * Creates the ticket of a recurring rule. The ticket and the new schedule are saved in one transaction, so a rule can
 * not make the same ticket twice. Returns null when a scheduled run was already taken by another cron call.
 * Throws when the ticket was not created (nothing is saved then, except the failed run in the history).
 */
export async function runRecurringRule(rule: Rule, now: Date, mode: RunMode): Promise<{ ticketId: number } | null> {
  let ticketId: number | null
  let title = ''
  let assigneeIds: string[] = []
  try {
    title = applyRecurringTicketTemplate(rule.title, now, rule.timezone)
    const description = rule.description ? applyRecurringTicketTemplate(rule.description, now, rule.timezone) : null
    assigneeIds = await keepActiveUserIds([...new Set(Array.isArray(rule.assigneeIds) ? rule.assigneeIds : [])])

    const changes: Partial<Rule> = { lastRunAt: now, updatedAt: now }
    if (mode !== 'just_run') {
      // "advance": this ticket takes the place of the upcoming run, so continue from that run (never earlier than now).
      const next =
        mode === 'scheduled' ? nextScheduledRun(rule, now) : nextRunAfter(rule, rule.nextRunAt && rule.nextRunAt > now ? rule.nextRunAt : now)
      changes.nextRunAt = next
      if (!next) changes.isActive = false
    }

    ticketId = await db.transaction(async (tx) => {
      // The row stays locked until the ticket is saved. A second cron call waits here, then no longer finds the rule due.
      const claimed = await tx
        .update(recurringTickets)
        .set(changes)
        .where(
          mode === 'scheduled'
            ? and(
                eq(recurringTickets.id, rule.id),
                eq(recurringTickets.isActive, true),
                isNotNull(recurringTickets.nextRunAt),
                lte(recurringTickets.nextRunAt, now)
              )
            : eq(recurringTickets.id, rule.id)
        )
        .returning({ id: recurringTickets.id })
      if (claimed.length === 0) return null

      const [row] = await tx
        .insert(tickets)
        .values({
          title,
          description,
          status: rule.ticketStatus ?? 'open',
          priority: rule.companyId ? null : rule.ticketPriority || null,
          dueDate: rule.dueInDays ? new Date(now.getTime() + rule.dueInDays * 86_400_000) : null,
          teamId: rule.teamId ?? null,
          companyId: rule.companyId ?? null,
          typeId: rule.ticketTypeId ?? null,
          visibility: rule.visibility ?? 'team',
          createdBy: rule.createdBy ?? null,
          contactUserId: rule.contactUserId ?? null,
          createdVia: 'recurring',
          ticketType: 'support',
        })
        .returning({ id: tickets.id })
      if (!row) throw new Error('Failed to insert ticket')

      // Company support queue rank inside the same transaction (FOR UPDATE serializes concurrent runs)
      const desiredRank = parseCompanyTicketDesiredRank(rule.ticketPriority ?? 0)
      const scope = await resolveSupportQueueScope(tx, row.id)
      if (scope?.kind === 'company') await assignCompanySupportTicketRank(tx, scope.companyId, row.id, desiredRank)
      else if (scope) await assignCreatorSupportTicketRank(tx, scope.userId, row.id, desiredRank)

      if (assigneeIds.length > 0) {
        await tx.insert(ticketAssignees).values(assigneeIds.map((userId) => ({ ticketId: row.id, userId })))
      }
      const ruleTagIds = Array.isArray(rule.tagIds) ? rule.tagIds : []
      // Skip tags deleted since the rule was saved; a dangling id would fail the FK and the whole run.
      const tagIds = ruleTagIds.length
        ? (await tx.select({ id: tags.id }).from(tags).where(inArray(tags.id, ruleTagIds))).map((t) => t.id)
        : []
      if (tagIds.length > 0) {
        await tx.insert(ticketTags).values(tagIds.map((tagId) => ({ ticketId: row.id, tagId }))).onConflictDoNothing()
      }
      return row.id
    })
  } catch (err) {
    await db
      .insert(recurringTicketRuns)
      .values({ recurringTicketId: rule.id, ticketId: null, ranAt: now, status: 'failed', error: err instanceof Error ? err.message : String(err) })
      .catch((e) => console.error(`[recurring-tickets] Could not log the failed run of rule ${rule.id}:`, e))
    if (mode === 'scheduled') {
      await rescheduleFailed(rule, now).catch((e) => console.error(`[recurring-tickets] Could not reschedule rule ${rule.id}:`, e))
    }
    throw err
  }
  if (ticketId === null) return null

  // The ticket exists from here on: a problem below is only logged, it must never count as a failed run.
  await applyRecurringRuleSkills(ticketId, rule)
  await db
    .insert(recurringTicketRuns)
    .values({ recurringTicketId: rule.id, ticketId, ranAt: now, status: 'success' })
    .catch((e) => console.error(`[recurring-tickets] Could not log the run of rule ${rule.id}:`, e))
  try {
    // Nobody pressed a button, so there is no actor to leave out: the rule's creator is told too when they are assigned.
    await notifyTicketUsers({
      recipientUserIds: assigneeIds,
      ticketId,
      ticketTitle: title,
      type: 'new_ticket_assignee',
      title: 'New ticket assignment',
      body: `You were assigned to "${title}" (recurring ticket)`,
      actorUserId: '',
      actorName: 'Recurring ticket',
    })
  } catch (e) {
    console.error(`[recurring-tickets] Notifying assignees failed for rule ${rule.id} ticket #${ticketId}:`, e)
  }
  try {
    await sendRecurringTicketCreatedEmail({
      ticketId,
      ticketTitle: title,
      companyId: rule.companyId ?? null,
      contactUserId: rule.contactUserId ?? null,
      createdByUserId: rule.createdBy ?? null,
    })
  } catch (e) {
    console.error(`[recurring-tickets] Email failed for rule ${rule.id} ticket #${ticketId}:`, e)
  }
  return { ticketId }
}

/** Try again in a while, or after MAX_ATTEMPTS failures give up on this date and wait for the next one. */
async function rescheduleFailed(rule: Rule, now: Date): Promise<void> {
  const since = new Date(now.getTime() - RETRY_MINUTES * (MAX_ATTEMPTS + 1) * 60_000)
  const [row] = await db
    .select({ failures: sql<number>`count(*)::int` })
    .from(recurringTicketRuns)
    .where(and(eq(recurringTicketRuns.recurringTicketId, rule.id), eq(recurringTicketRuns.status, 'failed'), gte(recurringTicketRuns.ranAt, since)))
  const giveUp = (row?.failures ?? 0) >= MAX_ATTEMPTS
  const next = giveUp ? nextScheduledRun(rule, now) : new Date(now.getTime() + RETRY_MINUTES * 60_000)
  await db
    .update(recurringTickets)
    .set({ nextRunAt: next, updatedAt: now, ...(next ? {} : { isActive: false }) })
    // Only while it is still due: leaves a rule that was edited or paused in the meantime alone.
    .where(and(eq(recurringTickets.id, rule.id), eq(recurringTickets.isActive, true), lte(recurringTickets.nextRunAt, now)))
}
