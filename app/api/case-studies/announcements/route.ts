import { and, desc, eq, notExists } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { auth } from '@/auth'
import { caseStudies, caseStudyReads, db } from '@/lib/db'
import { wibTodayYmd } from '@/lib/user-capacity'

export const dynamic = 'force-dynamic'

/** GET /api/case-studies/announcements - case studies released today (WIB) that this staff member has not opened yet, for the dashboard. */
export async function GET() {
  const session = await auth()
  const userId = session?.user?.id
  const role = ((session?.user as { role?: string } | undefined)?.role ?? '').toLowerCase()
  if (!userId || !role || role === 'customer') return NextResponse.json({ items: [] })
  const rows = await db
    .select({ id: caseStudies.id, title: caseStudies.title, thumbnailUrl: caseStudies.thumbnailUrl })
    .from(caseStudies)
    .where(
      and(
        eq(caseStudies.status, 'published'),
        eq(caseStudies.releaseDate, wibTodayYmd()),
        notExists(db.select({ x: caseStudyReads.userId }).from(caseStudyReads).where(and(eq(caseStudyReads.caseStudyId, caseStudies.id), eq(caseStudyReads.userId, userId))))
      )
    )
    .orderBy(desc(caseStudies.createdAt))
    .limit(5)
  return NextResponse.json({ items: rows.map((r) => ({ id: r.id, title: r.title, thumbnail_url: r.thumbnailUrl })) })
}
