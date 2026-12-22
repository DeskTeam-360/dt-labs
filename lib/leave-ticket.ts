import { eq } from 'drizzle-orm'

import { db, leaveRequests, ticketAssignees, ticketComments, tickets } from '@/lib/db'
import { notifyTicketUsers } from '@/lib/firebase/ticket-notifications-server'
import { loadApprovers } from '@/lib/leave-requests'
import { leaveLabel } from '@/lib/leave-types'
import { escapeHtml, siteUrl } from '@/lib/plain-email'
import { logTicketActivity } from '@/lib/ticket-activity-log'
import { assignSupportTicketPriorityRank, compactSupportQueueAfterRemoval, resolveSupportQueueScope } from '@/lib/ticket-company-priority-order'

/**
 * Tells HR about a new leave request with a ticket (no email). It is assigned to operations (HR), or to the administrators when there is no HR.
 * It starts without a team, so every team member can open it; HR moves it to their own team when it should be private.
 */
export async function createLeaveTicket(r: { id: string; userId: string; fullName: string; leaveType: string; startDate: string; endDate: string; reason: string }): Promise<number> {
  const approvers = await loadApprovers(r.userId)
  const hr = approvers.filter((a) => a.role === 'operations')
  const assigneeIds = (hr.length ? hr : approvers).map((a) => a.id)
  if (assigneeIds.length === 0) throw new Error('Nobody can decide leave requests')

  const days = r.startDate === r.endDate ? r.startDate : `${r.startDate} to ${r.endDate}`
  const title = `${leaveLabel(r.leaveType)} request: ${r.fullName} (${days})`.slice(0, 255)
  const description =
    `<p><strong>${escapeHtml(r.fullName)}</strong> asks for ${escapeHtml(leaveLabel(r.leaveType))}: <strong>${days}</strong>.</p>` +
    (r.reason ? `<p><strong>Reason:</strong><br>${escapeHtml(r.reason).replace(/\r?\n/g, '<br>')}</p>` : '') +
    `<p><a href="${siteUrl()}/leave-request?request=${r.id}">Open the request to approve or reject it</a></p>` +
    `<p>This ticket closes by itself after the decision.</p>`

  const ticketId = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(tickets)
      .values({ title, description, status: 'open', visibility: 'team', priority: null, createdBy: r.userId, createdVia: 'leave', ticketType: 'support' })
      .returning({ id: tickets.id })
    await assignSupportTicketPriorityRank(tx, row.id, 'append')
    await tx.insert(ticketAssignees).values(assigneeIds.map((userId) => ({ ticketId: row.id, userId })))
    await tx.update(leaveRequests).set({ ticketId: row.id }).where(eq(leaveRequests.id, r.id))
    return row.id
  })

  // The ticket exists: a problem below is only logged.
  try {
    await logTicketActivity({ ticketId, actorUserId: r.userId, actorRole: 'agent', action: 'ticket_created', metadata: { title, created_via: 'leave', assignee_count: assigneeIds.length } })
    await notifyTicketUsers({
      recipientUserIds: assigneeIds,
      ticketId,
      ticketTitle: title,
      type: 'new_ticket_assignee',
      title: 'New leave request',
      body: `${r.fullName} asks for ${leaveLabel(r.leaveType)}: ${days}`,
      actorUserId: r.userId,
      actorName: r.fullName,
    })
  } catch (e) {
    console.error(`[leave] ticket #${ticketId} notify:`, e)
  }
  return ticketId
}

/** The request was decided or cancelled: writes who did it on the ticket and closes it. Never throws. */
export async function closeLeaveTicket(ticketId: number | null, outcome: 'approved' | 'rejected' | 'cancelled', byUserId: string) {
  if (!ticketId) return
  try {
    const changed = await db.transaction(async (tx) => {
      const [cur] = await tx.select({ status: tickets.status }).from(tickets).where(eq(tickets.id, ticketId)).limit(1)
      if (!cur) return null
      await tx.insert(ticketComments).values({ ticketId, userId: byUserId, comment: `<p>Leave request ${outcome}.</p>`, visibility: 'note', authorType: 'agent' })
      if (cur.status === 'closed') return null
      const scope = await resolveSupportQueueScope(tx, ticketId)
      await tx.update(tickets).set({ status: 'closed', priority: null, updatedAt: new Date() }).where(eq(tickets.id, ticketId))
      if (scope) await compactSupportQueueAfterRemoval(tx, scope, ticketId)
      return cur.status
    })
    if (changed) {
      await logTicketActivity({ ticketId, actorUserId: byUserId, actorRole: 'agent', action: 'ticket_updated', metadata: { changed_keys: ['status'], changes: { status: { from: changed, to: 'closed' } } } })
    }
  } catch (e) {
    console.error(`[leave] could not close ticket #${ticketId}:`, e)
  }
}
