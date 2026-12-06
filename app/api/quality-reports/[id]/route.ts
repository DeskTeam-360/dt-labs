import { and, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { db, qualityReports } from '@/lib/db'
import { isQualityAdmin, qualityCaller } from '@/lib/quality-reports'

export const dynamic = 'force-dynamic'

/**
 * PATCH /api/quality-reports/{id} { reason } - cancel a record. There is no delete: a cancelled record stays in the list with who cancelled it and why.
 * An administrator can cancel any; a manager only the ones they wrote. A cancelled record cannot be brought back (write a new one).
 */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const c = await qualityCaller(request)
  if (c.error) return c.error
  const { id } = await ctx.params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const b = (await request.json().catch(() => ({}))) as { reason?: unknown }
  const reason = String(b.reason ?? '').trim().slice(0, 2000)
  if (reason.length < 3) return NextResponse.json({ error: 'Give a reason for cancelling' }, { status: 400 })
  const [r] = await db.select().from(qualityReports).where(eq(qualityReports.id, id)).limit(1)
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (r.status !== 'active') return NextResponse.json({ error: 'This record is already cancelled' }, { status: 409 })
  if (!isQualityAdmin(c.me.role) && r.createdBy !== c.me.id) return NextResponse.json({ error: 'Only an administrator or the person who wrote it can cancel it' }, { status: 403 })
  const [done] = await db
    .update(qualityReports)
    .set({ status: 'cancelled', cancelledBy: c.me.id, cancelledAt: new Date(), cancelReason: reason })
    .where(and(eq(qualityReports.id, id), eq(qualityReports.status, 'active')))
    .returning({ id: qualityReports.id })
  if (!done) return NextResponse.json({ error: 'This record was just cancelled' }, { status: 409 })
  return NextResponse.json({ ok: true })
}
