import { and, eq, sql } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { auth } from '@/auth'
import { visibleToReaders } from '@/lib/case-studies'
import { caseStudies, caseStudyReads, db } from '@/lib/db'

export const dynamic = 'force-dynamic'

/** POST /api/case-studies/{id}/read - the signed-in staff member opened the case study. Counts the visit (session only, not API keys). */
export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await auth()
  const userId = session?.user?.id
  const role = ((session?.user as { role?: string } | undefined)?.role ?? '').toLowerCase()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!role || role === 'customer') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const { id } = await ctx.params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  // Only a case study this person can really open counts (a draft opened by a writer for editing does not).
  const [r] = await db.select({ id: caseStudies.id }).from(caseStudies).where(and(eq(caseStudies.id, id), visibleToReaders())).limit(1)
  if (!r) return NextResponse.json({ ok: true, counted: false })
  await db
    .insert(caseStudyReads)
    .values({ caseStudyId: id, userId })
    .onConflictDoUpdate({ target: [caseStudyReads.caseStudyId, caseStudyReads.userId], set: { lastReadAt: new Date(), readCount: sql`${caseStudyReads.readCount} + 1` } })
  return NextResponse.json({ ok: true, counted: true })
}
