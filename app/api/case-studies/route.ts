import { and, desc, eq, gte, ilike, inArray, lte, ne, or, sql } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { CASE_STUDY_STATUSES, caseStudyCaller, plainExcerpt, readCaseStudyInput, visibleToReaders } from '@/lib/case-studies'
import { caseStudies, caseStudyReads, db } from '@/lib/db'
import { isValidYmd } from '@/lib/user-capacity'

export const dynamic = 'force-dynamic'

/**
 * GET /api/case-studies?q=&tag=a,b&from=&to=&status=  (scope `case-studies:write` for API keys)
 * Staff see the published, released ones. Administrators, operations and managers also see drafts (and trash with status=trash).
 * from/to keep the ones whose event overlaps those days. Without content: open one for the text.
 */
export async function GET(request: Request) {
  const c = await caseStudyCaller(request)
  if (c.error) return c.error
  const sp = new URL(request.url).searchParams
  const q = (sp.get('q') ?? '').trim().slice(0, 100)
  const tagList = (sp.get('tag') ?? '').split(/[,;]/).map((t) => t.trim()).filter(Boolean)
  const from = sp.get('from')
  const to = sp.get('to')
  const status = sp.get('status') ?? ''

  const conds = [
    c.writer ? (CASE_STUDY_STATUSES as readonly string[]).includes(status) ? eq(caseStudies.status, status) : ne(caseStudies.status, 'trash') : visibleToReaders(),
    q ? or(ilike(caseStudies.title, `%${q}%`), ilike(caseStudies.content, `%${q}%`)) : undefined,
    tagList.length ? sql`EXISTS (SELECT 1 FROM unnest(${caseStudies.tags}) t WHERE lower(t) = ANY(${tagList.map((t) => t.toLowerCase())}))` : undefined,
    isValidYmd(from) ? or(gte(caseStudies.incidentTo, from as string), sql`${caseStudies.incidentTo} IS NULL AND ${caseStudies.incidentFrom} >= ${from}`) : undefined,
    isValidYmd(to) ? lte(caseStudies.incidentFrom, to as string) : undefined,
  ]
  const rows = await db
    .select()
    .from(caseStudies)
    .where(and(...conds))
    .orderBy(desc(sql`coalesce(${caseStudies.releaseDate}, ${caseStudies.createdAt}::date)`), desc(caseStudies.createdAt))
    .limit(200)

  const readIds = new Set(
    rows.length ? (await db.select({ id: caseStudyReads.caseStudyId }).from(caseStudyReads).where(and(eq(caseStudyReads.userId, c.me.id), inArray(caseStudyReads.caseStudyId, rows.map((r) => r.id))))).map((r) => r.id) : []
  )
  // Tags to filter by: every tag in use among what this person may see.
  const tagRows = await db.execute(sql`SELECT DISTINCT t AS tag FROM case_studies, unnest(tags) t WHERE ${c.writer ? sql`status <> 'trash'` : sql`status = 'published' AND (release_date IS NULL OR release_date <= (now() AT TIME ZONE 'Asia/Jakarta')::date)`} ORDER BY 1`)
  return NextResponse.json({
    data: rows.map((r) => ({
      id: r.id,
      title: r.title,
      excerpt: plainExcerpt(r.content),
      tags: r.tags ?? [],
      incident_from: r.incidentFrom,
      incident_to: r.incidentTo,
      release_date: r.releaseDate,
      status: r.status,
      thumbnail_url: r.thumbnailUrl,
      created_at: new Date(r.createdAt).toISOString(),
      read: readIds.has(r.id),
    })),
    all_tags: (tagRows as unknown as { tag: string }[]).map((t) => t.tag),
    can_write: c.writer,
  })
}

/** POST /api/case-studies { title, content (HTML), tags, incident_from, incident_to, release_date, status, thumbnail_url, via } - writers only. */
export async function POST(request: Request) {
  const c = await caseStudyCaller(request)
  if (c.error) return c.error
  if (!c.writer) return NextResponse.json({ error: 'Only administrators, operations and managers can write case studies' }, { status: 403 })
  const parsed = readCaseStudyInput((await request.json().catch(() => ({}))) as Record<string, unknown>, true)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const d = parsed.data
  const [row] = await db
    .insert(caseStudies)
    .values({
      title: d.title!,
      content: d.content ?? '',
      tags: d.tags ?? [],
      incidentFrom: d.incidentFrom ?? null,
      incidentTo: d.incidentTo ?? null,
      releaseDate: d.releaseDate ?? null,
      status: d.status ?? 'draft',
      thumbnailUrl: d.thumbnailUrl ?? null,
      createdBy: c.me.id,
      createdVia: d.createdVia ?? null,
    })
    .returning({ id: caseStudies.id })
  return NextResponse.json({ id: row.id }, { status: 201 })
}
