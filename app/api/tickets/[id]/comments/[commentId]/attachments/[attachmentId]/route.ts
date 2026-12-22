import { and, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { auth } from '@/auth'
import { commentAttachments, db, ticketAttachments, ticketComments } from '@/lib/db'
import { bumpTicketDataVersion } from '@/lib/firebase/ticket-sync-server'
import { deleteObject } from '@/lib/storage-provider'
import type { TicketActorRole } from '@/lib/ticket-activity-log'
import { logTicketActivity } from '@/lib/ticket-activity-log'

/**
 * DELETE /api/tickets/[id]/comments/[commentId]/attachments/[attachmentId]
 * Same edit rules as PATCH comment: own comment, or (team only) another agent's note.
 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; commentId: string; attachmentId: string }> }
) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { id, commentId, attachmentId } = await params
  const ticketId = parseInt(id, 10)
  if (Number.isNaN(ticketId)) {
    return NextResponse.json({ error: 'Invalid ticket ID' }, { status: 400 })
  }

  const [comment] = await db
    .select({
      id: ticketComments.id,
      ticketId: ticketComments.ticketId,
      userId: ticketComments.userId,
      visibility: ticketComments.visibility,
    })
    .from(ticketComments)
    .where(and(eq(ticketComments.id, commentId), eq(ticketComments.ticketId, ticketId)))
    .limit(1)

  if (!comment) {
    return NextResponse.json({ error: 'Comment not found' }, { status: 404 })
  }
  const role = (session.user as { role?: string }).role?.toLowerCase()
  const mayEditOthersNote = role !== 'customer' && comment.visibility === 'note'
  if (comment.userId !== session.user.id && !mayEditOthersNote) {
    return NextResponse.json({ error: "Cannot remove files from another agent's reply" }, { status: 403 })
  }

  const [att] = await db
    .select({
      id: commentAttachments.id,
      filePath: commentAttachments.filePath,
      fileUrl: commentAttachments.fileUrl,
      fileName: commentAttachments.fileName,
    })
    .from(commentAttachments)
    .where(and(eq(commentAttachments.id, attachmentId), eq(commentAttachments.commentId, commentId)))
    .limit(1)

  if (!att) {
    return NextResponse.json({ error: 'Attachment not found' }, { status: 404 })
  }

  await db.delete(commentAttachments).where(eq(commentAttachments.id, attachmentId))

  const fp = att.filePath?.trim()
  // Split and merged tickets point to the same stored file: keep it while anything else still uses it.
  const [[otherComment], [otherTicket]] = await Promise.all([
    db.select({ id: commentAttachments.id }).from(commentAttachments).where(eq(commentAttachments.fileUrl, att.fileUrl)).limit(1),
    db.select({ id: ticketAttachments.id }).from(ticketAttachments).where(eq(ticketAttachments.fileUrl, att.fileUrl)).limit(1),
  ])
  if (fp && !otherComment && !otherTicket) {
    const result = await deleteObject(fp.replace(/^\/+/, ''))
    if (!result.ok) {
      console.error('[DELETE comment attachment] storage', result.error)
    }
  }

  const actorRole: TicketActorRole = role === 'customer' ? 'customer' : 'agent'
  await logTicketActivity({
    ticketId,
    actorUserId: session.user.id,
    actorRole,
    action: 'comment_attachment_deleted',
    relatedCommentId: commentId,
    metadata: { file_name: att.fileName ?? '' },
  })

  bumpTicketDataVersion(ticketId)
  return NextResponse.json({ ok: true })
}
