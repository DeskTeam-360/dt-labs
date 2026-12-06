/**
 * Automation rules engine: evaluate conditions and apply actions when tickets are
 * created, updated, or when a new comment/reply/note is added.
 */
import bcrypt from 'bcryptjs'
import { and, desc, eq, ilike, inArray, or } from 'drizzle-orm'

import { keepActiveUserIds } from '@/lib/active-users'
import { sendAutomationLog } from '@/lib/automation-log-webhook'
import { db } from '@/lib/db'
import {
  automationRules,
  companies,
  companyUsers,
  teams,
  ticketAssignees,
  ticketChecklist,
  ticketComments,
  ticketPriorities,
  tickets,
  ticketStatuses,
  ticketTags,
  ticketTypes,
  users,
} from '@/lib/db'

import type { AutomationActions } from './automation-actions-types'
import { AUTOMATION_ALL, AUTOMATION_NOTE_USER_ID, AUTOMATION_REAL_SENDER } from './automation-constants'
import type { OurCondition, OurConditionGroup, OurConditionLeaf } from './condition-builder-utils'
import { bumpTicketDataVersion } from './firebase/ticket-sync-server'
import { diffTicketSnapshots, enrichActivityEntityLabels, loadTicketActivitySnapshot, logTicketActivity } from './ticket-activity-log'
import { coerceTicketType, DEFAULT_TICKET_TYPE, parseTicketType } from './ticket-classification'
import { applyCompanySupportPriorityRank } from './ticket-company-priority-order'

function automationNoteHtmlHasText(html: string | undefined | null): boolean {
  if (!html?.trim()) return false
  const text = html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > 0
}

export interface TicketContext {
  id: number
  /** Ticket title (portal & API). Condition field `subject` also reads this (email-style name). */
  title?: string | null
  description?: string | null
  status?: string | null
  /** Integer ticket Priority value */
  priority?: number | null
  /** @deprecated Mapped from priority for legacy automation rules */
  priority_slug?: string | null
  /** Ticket type slug (ticket_types.slug), for conditions e.g. Type = bug */
  type_slug?: string | null
  /** Row ticket_type: support | spam | trash */
  ticket_type?: string | null
  company_id?: string | null
  created_via?: string | null
  team_id?: string | null
  visibility?: string | null
  sender_email?: string | null
  sender_domain?: string | null
  /** The person behind a "via Service" email (Reply-To or the address in the display name). Set when the ticket is created from email. */
  real_sender_email?: string | null
  real_sender_domain?: string | null
  assignee_ids?: string[]
  /** Set for event ticket_comment_added: reply | note */
  comment_visibility?: string | null
  /** Set for event ticket_comment_added: agent | customer | automation */
  comment_author_type?: string | null
  /** Days since ticket was last updated (for time_trigger rules) */
  days_since_updated?: number | null
}

export type AutomationEventType =
  | 'ticket_created'
  | 'ticket_updated'
  | 'ticket_comment_added'
  | 'ticket_reply_added'
  | 'ticket_note_added'

function isLeaf(c: OurCondition): c is OurConditionLeaf {
  return !('conditions' in c) || !Array.isArray((c as OurConditionGroup).conditions)
}

function isEmptyAutomationValue(raw: unknown): boolean {
  if (raw === null || raw === undefined) return true
  if (typeof raw === 'string') return raw.trim() === ''
  if (Array.isArray(raw)) return raw.length === 0
  return false
}

function evalLeaf(leaf: OurConditionLeaf, ctx: TicketContext): boolean {
  const field = String(leaf.field || '').toLowerCase()
  const op = String(leaf.operator || '=')
    .toLowerCase()
    .replace(/\s+/g, '')
  const expectVal = leaf.value

  if (field === 'priority') {
    const act = ctx.priority
    const actNum =
      act === null || act === undefined || Number.isNaN(Number(act)) ? NaN : Number(act)
    const expNum = Number(expectVal)

    if (op === 'null' || op === 'isnull') {
      return act === null || act === undefined || Number.isNaN(actNum)
    }
    if (op === 'notnull' || op === 'isnotnull') {
      return act !== null && act !== undefined && !Number.isNaN(actNum)
    }

    switch (op) {
      case '=':
        return !Number.isNaN(actNum) && !Number.isNaN(expNum) && actNum === expNum
      case '!=':
        return Number.isNaN(actNum) || Number.isNaN(expNum) || actNum !== expNum
      case 'in': {
        const list = String(expectVal ?? '')
          .split(',')
          .map((s) => parseInt(s.trim(), 10))
          .filter((n) => !Number.isNaN(n))
        return list.length > 0 && !Number.isNaN(actNum) && list.includes(actNum)
      }
      case 'notin': {
        const list = String(expectVal ?? '')
          .split(',')
          .map((s) => parseInt(s.trim(), 10))
          .filter((n) => !Number.isNaN(n))
        return list.length === 0 || Number.isNaN(actNum) || !list.includes(actNum)
      }
      default: {
        const slug = (ctx.priority_slug ?? '').toLowerCase()
        const expectStr = String(expectVal ?? '').toLowerCase()
        if (slug) return slug === expectStr
        return String(ctx.priority ?? '').toLowerCase() === expectStr
      }
    }
  }

  // Numeric comparison for days_since_updated
  if (field === 'days_since_updated') {
    const actual = ctx.days_since_updated ?? null
    if (actual === null) return false
    const expected = Number(expectVal)
    if (!Number.isFinite(expected)) return false
    switch (op) {
      case '>': return actual > expected
      case '>=': return actual >= expected
      case '<': return actual < expected
      case '<=': return actual <= expected
      case '=': return actual === expected
      case '!=': return actual !== expected
      default: return actual > expected
    }
  }

  const getRaw = (): unknown => {
    switch (field) {
      case 'subject':
      case 'title':
        return ctx.title ?? null
      case 'description':
        return ctx.description ?? null
      case 'type':
      case 'type_slug':
        return ctx.type_slug ?? null
      case 'ticket_type':
        return ctx.ticket_type ?? null
      case 'status':
        return ctx.status ?? null
      case 'sender_domain':
        return ctx.sender_domain ?? null
      case 'sender_email':
        return ctx.sender_email ?? null
      case 'real_sender_domain':
        return ctx.real_sender_domain ?? null
      case 'real_sender_email':
        return ctx.real_sender_email ?? null
      case 'assignee_id':
        return (ctx.assignee_ids ?? [])[0] ?? null
      case 'created_via':
        return ctx.created_via ?? null
      case 'comment_visibility':
        return ctx.comment_visibility ?? null
      case 'comment_author_type':
        return ctx.comment_author_type ?? null
      default:
        return null
    }
  }

  const raw = getRaw()

  if (op === 'null' || op === 'isnull') {
    return isEmptyAutomationValue(raw)
  }
  if (op === 'notnull' || op === 'isnotnull') {
    return !isEmptyAutomationValue(raw)
  }

  const actualStr = raw === null || raw === undefined ? '' : String(raw).toLowerCase()
  const expectStr = String(expectVal ?? '').toLowerCase()

  switch (op) {
    case '=':
      return actualStr === expectStr
    case '!=':
      return actualStr !== expectStr
    case 'contains':
      return actualStr.includes(expectStr)
    case 'beginswith':
      return actualStr.startsWith(expectStr)
    case 'endswith':
      return actualStr.endsWith(expectStr)
    case 'in': {
      const list = String(expectVal ?? '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
      return list.length > 0 && list.includes(actualStr)
    }
    case 'notin': {
      const list = String(expectVal ?? '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
      return list.length === 0 || !list.includes(actualStr)
    }
    default:
      return actualStr === expectStr
  }
}

function evalConditions(cond: OurConditionGroup, ctx: TicketContext): boolean {
  const operator = (cond.operator ?? 'AND').toUpperCase()
  const conditions = cond.conditions ?? []

  if (conditions.length === 0) return true

  const results = conditions.map((c) => {
    if (isLeaf(c)) return evalLeaf(c, ctx)
    return evalConditions(c as OurConditionGroup, ctx)
  })

  return operator === 'OR' ? results.some(Boolean) : results.every(Boolean)
}

const FIELD_LABEL: Record<string, string> = {
  subject: 'Subject',
  title: 'Subject',
  description: 'Description',
  priority: 'Priority',
  status: 'Status',
  type: 'Ticket type',
  type_slug: 'Ticket type',
  ticket_type: 'Classification',
  sender_domain: 'Sender Domain',
  sender_email: 'Sender Email',
  real_sender_domain: 'Real Sender Domain',
  real_sender_email: 'Real Sender Email',
  assignee_id: 'Assignee',
  created_via: 'Created Via',
  days_since_updated: 'Days since last updated',
  comment_visibility: 'Comment visibility',
  comment_author_type: 'Comment author',
}

const OPERATOR_TEXT: Record<string, string> = {
  '=': 'is',
  '!=': 'is not',
  contains: 'contains',
  notcontains: 'does not contain',
  startswith: 'starts with',
  beginswith: 'starts with',
  endswith: 'ends with',
  in: 'is one of',
  notin: 'is not one of',
  null: 'is empty',
  isnull: 'is empty',
  notnull: 'is not empty',
  isnotnull: 'is not empty',
  '>': 'is more than',
  '>=': 'is at least',
  '<': 'is less than',
  '<=': 'is at most',
}

function clip(v: unknown, n = 80): string {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim()
  return s.length > n ? `${s.slice(0, n)}…` : s
}

/** What the ticket had in a condition's field, for the "why did this run" note. */
function fieldValueForLog(field: string, ctx: TicketContext): unknown {
  switch (field) {
    case 'subject':
    case 'title':
      return ctx.title
    case 'description':
      return ctx.description
    case 'priority':
      return ctx.priority
    case 'status':
      return ctx.status
    case 'type':
    case 'type_slug':
      return ctx.type_slug
    case 'ticket_type':
      return ctx.ticket_type
    case 'sender_domain':
      return ctx.sender_domain
    case 'sender_email':
      return ctx.sender_email
    case 'real_sender_domain':
      return ctx.real_sender_domain
    case 'real_sender_email':
      return ctx.real_sender_email
    case 'assignee_id':
      return (ctx.assignee_ids ?? [])[0]
    case 'created_via':
      return ctx.created_via
    case 'days_since_updated':
      return ctx.days_since_updated
    case 'comment_visibility':
      return ctx.comment_visibility
    case 'comment_author_type':
      return ctx.comment_author_type
    default:
      return null
  }
}

/** The conditions that were true, in words: ["Sender Domain is \"provencontent.com\"", ...]. Used for the activity log. */
function describeMatch(cond: OurConditionGroup, ctx: TicketContext): string[] {
  const out: string[] = []
  for (const c of cond.conditions ?? []) {
    if (!isLeaf(c)) {
      if (evalConditions(c as OurConditionGroup, ctx)) out.push(...describeMatch(c as OurConditionGroup, ctx))
      continue
    }
    if (!evalLeaf(c, ctx)) continue
    out.push(describeLeaf(c, ctx))
  }
  return out
}

/**
 * One condition in words, e.g. `Sender Domain is "provencontent.com"`.
 * `withActual` always adds what the ticket has (used by Test rule); otherwise only when it is not an exact match.
 */
export function describeLeaf(c: OurConditionLeaf, ctx: TicketContext, withActual = false): string {
  const field = String(c.field || '').toLowerCase()
  const op = String(c.operator || '=').toLowerCase().replace(/\s+/g, '')
  const label = FIELD_LABEL[field] ?? field
  const verb = OPERATOR_TEXT[op] ?? op
  const empty = op === 'null' || op === 'isnull' || op === 'notnull' || op === 'isnotnull'
  const expected = empty ? '' : ` "${clip(c.value)}"`
  const actual = fieldValueForLog(field, ctx)
  const hasActual = actual !== null && actual !== undefined && String(actual).trim() !== ''
  if (withActual) return `${label} ${verb}${expected} (ticket has ${hasActual ? `"${clip(actual)}"` : 'nothing'})`
  const showActual = !empty && op !== '=' && hasActual
  return `${label} ${verb}${expected}${showActual ? ` (was "${clip(actual)}")` : ''}`
}

/** Whether one condition is true for this ticket (Test rule). */
export function conditionLeafPasses(leaf: OurConditionLeaf, ctx: TicketContext): boolean {
  return evalLeaf(leaf, ctx)
}

/** Whether a condition group is true for this ticket (Test rule). */
export function conditionsPass(cond: OurConditionGroup, ctx: TicketContext): boolean {
  return evalConditions(cond, ctx)
}

/** Load ticket + assignees for automation context (shared across triggers). */
/**
 * The user a "Set Contact" action points at. A specific user is checked (must exist and have an email).
 * "The real sender" finds the customer with the Reply-To / via-name address, and creates one when there is none.
 */
async function resolveAutomationContact(value: string, ctx: TicketContext, companyId: string | null): Promise<string | null> {
  if (value !== AUTOMATION_REAL_SENDER) {
    const [u] = await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.id, value)).limit(1)
    return u && String(u.email || '').trim() ? u.id : null
  }
  const email = ctx.real_sender_email?.trim().toLowerCase()
  if (!email) return null
  const [existing] = await db.select({ id: users.id }).from(users).where(ilike(users.email, email.replace(/[%_\\]/g, '\\$&'))).limit(1)
  if (existing) return existing.id
  const name = email.split('@')[0] || 'User'
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
  let pw = ''
  for (let i = 0; i < 24; i++) pw += chars[Math.floor(Math.random() * chars.length)]
  const [created] = await db
    .insert(users)
    .values({ email, fullName: name, role: 'customer', companyId, passwordHash: await bcrypt.hash(pw, 10) })
    .returning({ id: users.id })
  if (created && companyId) {
    await db.insert(companyUsers).values({ companyId, userId: created.id }).onConflictDoNothing()
  }
  return created?.id ?? null
}

export async function loadAutomationTicketContext(ticketId: number): Promise<TicketContext | null> {
  const [row] = await db
    .select({
      t: tickets,
      typeSlug: ticketTypes.slug,
    })
    .from(tickets)
    .leftJoin(ticketTypes, eq(tickets.typeId, ticketTypes.id))
    .where(eq(tickets.id, ticketId))
    .limit(1)
  if (!row?.t) return null
  const assigneeRows = await db
    .select({ userId: ticketAssignees.userId })
    .from(ticketAssignees)
    .where(eq(ticketAssignees.ticketId, ticketId))

  let prioritySlug: string | null = null
  if (row.t.priority != null) {
    const [pr] = await db
      .select({ slug: ticketPriorities.slug })
      .from(ticketPriorities)
      .where(or(eq(ticketPriorities.sortOrder, row.t.priority), eq(ticketPriorities.id, row.t.priority)))
      .limit(1)
    prioritySlug = pr?.slug ?? null
  }

  const t = row.t
  return {
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority ?? 0,
    priority_slug: prioritySlug,
    type_slug: row.typeSlug ?? null,
    ticket_type: coerceTicketType(t.ticketType),
    company_id: t.companyId,
    created_via: t.createdVia,
    team_id: t.teamId,
    visibility: t.visibility,
    assignee_ids: assigneeRows.map((r) => r.userId),
  }
}

/**
 * After a human or customer comment is saved. Skips author_type automation to avoid loops.
 */
export async function runTicketCommentAutomation(
  ticketId: number,
  comment: { visibility: string; authorType: string }
): Promise<void> {
  if (comment.authorType === 'automation') return
  const base = await loadAutomationTicketContext(ticketId)
  if (!base) return
  const ctx = {
    ...base,
    comment_visibility: comment.visibility ?? 'reply',
    comment_author_type: comment.authorType ?? 'agent',
  }
  const isNote = comment.visibility === 'note'
  await runAutomationRules('ticket_comment_added', ctx)
  await runAutomationRules(isNote ? 'ticket_note_added' : 'ticket_reply_added', ctx)
}

export async function runAutomationRules(
  eventType: AutomationEventType,
  ctx: TicketContext
): Promise<void> {
  const rows = await db
    .select()
    .from(automationRules)
    .where(
      and(
        eq(automationRules.eventType, eventType),
        eq(automationRules.status, true)
      )
    )
    /** Higher `priority` value runs first; every matching rule runs (not only the first). */
    .orderBy(desc(automationRules.priority))

  let didBumpTicketData = false
  const requestBump = () => {
    didBumpTicketData = true
  }

  for (const rule of rows) {
    if (!rule.conditions || typeof rule.conditions !== 'object') continue
    const cond = rule.conditions as OurConditionGroup
    if (!('operator' in cond) || !Array.isArray(cond.conditions)) continue

    const companyMatch = !rule.companyId || rule.companyId === ctx.company_id
    if (!companyMatch) continue
    if (!evalConditions(cond, ctx)) continue

    /** Why this rule ran, saved with its activity rows. */
    const why = { event: eventType, matched: describeMatch(cond, ctx), company_scoped: Boolean(rule.companyId) }

    sendAutomationLog({
      event: 'automation_matched',
      ticket_id: ctx.id,
      email: ctx.sender_email ?? '',
      subject: ctx.title ?? '',
      detail: `rule=${rule.name ?? rule.id} event=${eventType}`,
    }).catch(() => {})

    const actions = (rule.actions || {}) as AutomationActions
    const updates: Record<string, unknown> = {}

    let queuePriorityRaw: unknown | undefined
    if (
      actions.priority !== undefined &&
      actions.priority !== null &&
      `${actions.priority}`.trim() !== ''
    ) {
      queuePriorityRaw = actions.priority
    } else if (actions.priority_slug) {
      const [p] = await db
        .select({ sortOrder: ticketPriorities.sortOrder, id: ticketPriorities.id })
        .from(ticketPriorities)
        .where(eq(ticketPriorities.slug, String(actions.priority_slug)))
        .limit(1)
      if (p) queuePriorityRaw = p.sortOrder ?? p.id
    }

    if (actions.type_slug) {
      const [t] = await db
        .select({ id: ticketTypes.id })
        .from(ticketTypes)
        .where(eq(ticketTypes.slug, String(actions.type_slug)))
        .limit(1)
      if (t) updates.typeId = t.id
    }
    if (actions.status_slug) {
      const [st] = await db
        .select({ slug: ticketStatuses.slug })
        .from(ticketStatuses)
        .where(eq(ticketStatuses.slug, String(actions.status_slug)))
        .limit(1)
      if (st) updates.status = st.slug
    }
    // Removals first, so a rule can clear a value and then set a new one.
    if (actions.clear_team) updates.teamId = null
    if (actions.clear_company) updates.companyId = null
    if (actions.clear_contact) updates.contactUserId = null
    if (actions.team_id) {
      const [tm] = await db.select({ id: teams.id }).from(teams).where(eq(teams.id, actions.team_id)).limit(1)
      if (tm) updates.teamId = tm.id
    }
    if (actions.company_id) {
      const [co] = await db.select({ id: companies.id }).from(companies).where(eq(companies.id, actions.company_id)).limit(1)
      if (co) updates.companyId = co.id
    }
    if (actions.visibility) {
      updates.visibility = actions.visibility
    }
    if (actions.contact_user_id) {
      const contactId = await resolveAutomationContact(actions.contact_user_id, ctx, (updates.companyId as string | undefined) ?? ctx.company_id ?? null)
      if (contactId) updates.contactUserId = contactId
    }
    if (actions.ticket_type !== undefined && actions.ticket_type !== null && actions.ticket_type !== '') {
      const cls = parseTicketType(actions.ticket_type)
      if (cls) updates.ticketType = cls
    }

    const effectiveTicketType =
      updates.ticketType !== undefined
        ? coerceTicketType(updates.ticketType as string)
        : coerceTicketType(ctx.ticket_type)

    const useSupportQueueReorder = Boolean(
      ctx.company_id &&
        effectiveTicketType === DEFAULT_TICKET_TYPE &&
        queuePriorityRaw !== undefined
    )

    if (queuePriorityRaw !== undefined && !useSupportQueueReorder) {
      const n = Number(queuePriorityRaw)
      if (Number.isFinite(n)) {
        updates.priority = Math.max(0, Math.floor(n))
      }
    }

    const willMutateTicket =
      Object.keys(updates).length > 0 ||
      Boolean(actions.tag_ids?.length) ||
      Boolean(actions.remove_tag_ids?.length) ||
      Boolean(actions.remove_assignee_ids?.length) ||
      useSupportQueueReorder
    const beforeAuto = willMutateTicket ? await loadTicketActivitySnapshot(ctx.id) : null

    if (Object.keys(updates).length > 0 || useSupportQueueReorder) {
      await db.transaction(async (tx) => {
        if (Object.keys(updates).length > 0) {
          await tx
            .update(tickets)
            .set({ ...updates, updatedAt: new Date() } as typeof tickets.$inferInsert)
            .where(eq(tickets.id, ctx.id))
        }
        if (useSupportQueueReorder && queuePriorityRaw !== undefined) {
          await applyCompanySupportPriorityRank(tx, ctx.id, queuePriorityRaw)
        }
      })
      requestBump()
    }

    if (actions.remove_tag_ids?.length) {
      const all = actions.remove_tag_ids.includes(AUTOMATION_ALL)
      const gone = await db
        .delete(ticketTags)
        .where(all ? eq(ticketTags.ticketId, ctx.id) : and(eq(ticketTags.ticketId, ctx.id), inArray(ticketTags.tagId, actions.remove_tag_ids)))
        .returning({ tagId: ticketTags.tagId })
      if (gone.length > 0) requestBump()
    }

    if (actions.remove_assignee_ids?.length) {
      const all = actions.remove_assignee_ids.includes(AUTOMATION_ALL)
      const gone = await db
        .delete(ticketAssignees)
        .where(all ? eq(ticketAssignees.ticketId, ctx.id) : and(eq(ticketAssignees.ticketId, ctx.id), inArray(ticketAssignees.userId, actions.remove_assignee_ids)))
        .returning({ userId: ticketAssignees.userId })
      if (gone.length > 0) requestBump()
    }

    if (actions.tag_ids?.length) {
      const existing = await db
        .select({ tagId: ticketTags.tagId })
        .from(ticketTags)
        .where(eq(ticketTags.ticketId, ctx.id))
      const existingIds = new Set(existing.map((r) => r.tagId))
      const toAdd = actions.tag_ids.filter((id) => !existingIds.has(id))
      if (toAdd.length > 0) {
        await db.insert(ticketTags).values(
          toAdd.map((tagId) => ({
            ticketId: ctx.id,
            tagId,
          }))
        )
        requestBump()
      }
    }

    if (actions.assignee_ids?.length) {
      const existing = await db
        .select({ userId: ticketAssignees.userId })
        .from(ticketAssignees)
        .where(eq(ticketAssignees.ticketId, ctx.id))
      const existingIds = new Set(existing.map((r) => r.userId))
      const toAdd = await keepActiveUserIds(actions.assignee_ids.filter((id) => !existingIds.has(id)))
      if (toAdd.length > 0) {
        await db.insert(ticketAssignees).values(
          toAdd.map((userId) => ({ ticketId: ctx.id, userId }))
        ).onConflictDoNothing()
        requestBump()
      }
    }

    if (beforeAuto) {
      const afterAuto = await loadTicketActivitySnapshot(ctx.id)
      if (afterAuto) {
        const diff = diffTicketSnapshots(beforeAuto, afterAuto)
        if (Object.keys(diff).length > 0) {
          await logTicketActivity({
            ticketId: ctx.id,
            actorUserId: null,
            actorRole: 'automation',
            action: 'ticket_updated',
            metadata: {
              source: 'automation_rule',
              rule_id: rule.id,
              rule_name: rule.name ?? null,
              why,
              changed_keys: Object.keys(diff),
              changes: diff,
              entity_labels: await enrichActivityEntityLabels(diff),
            },
          })
        }
      }
    }

    if (automationNoteHtmlHasText(actions.add_note)) {
      const noteUserId = actions.add_note_user_id?.trim() || AUTOMATION_NOTE_USER_ID
      const [noteRow] = await db
        .insert(ticketComments)
        .values({
          ticketId: ctx.id,
          userId: noteUserId,
          comment: actions.add_note!.trim(),
          visibility: 'note',
          authorType: 'automation',
        })
        .returning({ id: ticketComments.id })
      if (noteRow) {
        requestBump()
        await logTicketActivity({
          ticketId: ctx.id,
          actorUserId: noteUserId,
          actorRole: 'automation',
          action: 'comment_added',
          relatedCommentId: noteRow.id,
          metadata: {
            visibility: 'note',
            author_type: 'automation',
            source: 'automation_rule',
            rule_id: rule.id,
            rule_name: rule.name ?? null,
            why,
          },
        })
      }
    }

    if (actions.add_checklist_items?.length) {
      const items = actions.add_checklist_items
        .map((t) => (typeof t === 'string' ? t : '').trim())
        .filter(Boolean)
      if (items.length > 0) {
        const existing = await db
          .select({ title: ticketChecklist.title, orderIndex: ticketChecklist.orderIndex })
          .from(ticketChecklist)
          .where(eq(ticketChecklist.ticketId, ctx.id))
        const existingTitles = new Set(existing.map((r) => r.title?.toLowerCase() ?? ''))
        const maxOrder = existing.reduce((m, r) => Math.max(m, r.orderIndex ?? 0), -1)
        const toAdd = items.filter((title) => !existingTitles.has(title.toLowerCase()))
        if (toAdd.length > 0) {
          await db.insert(ticketChecklist).values(
            toAdd.map((title, idx) => ({
              ticketId: ctx.id,
              title,
              isCompleted: false,
              orderIndex: maxOrder + 1 + idx,
            }))
          )
          requestBump()
        }
      }
    }

    const fresh = await loadAutomationTicketContext(ctx.id)
    if (fresh) {
      ctx.title = fresh.title
      ctx.description = fresh.description
      ctx.status = fresh.status
      ctx.priority_slug = fresh.priority_slug
      ctx.type_slug = fresh.type_slug
      ctx.company_id = fresh.company_id
      ctx.created_via = fresh.created_via
      ctx.team_id = fresh.team_id
      ctx.visibility = fresh.visibility
      ctx.assignee_ids = fresh.assignee_ids
    }
  }

  if (didBumpTicketData) {
    bumpTicketDataVersion(ctx.id)
  }
}
