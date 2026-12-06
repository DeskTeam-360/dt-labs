import { and, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { caseStudyCaller, readCaseStudyInput, visibleToReaders } from '@/lib/case-studies'
import { caseStudies, db, users } from '@/lib/db'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }
const UUID = /^[0-9a-f-]{36}$/i

/** GET /api/case-studies/{id} - the full case study. Staff open published, released ones; writers open any. */
export async function GET(request: Request, ctx: Ctx) {
  const c = await caseStudyCaller(request)
  if (c.error) return c.error
  const { id } = await ctx.params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const [r] = await db.select().from(caseStudies).where(c.writer ? eq(caseStudies.id, id) : and(eq(caseStudies.id, id), visibleToReaders())).limit(1)
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  let author: string | null = null
  if (r.createdBy) {
    const [u] = await db.select({ fullName: users.fullName, email: users.email }).from(users).where(eq(users.id, r.createdBy)).limit(1)
    author = u ? u.fullName || u.email : null
  }
  return NextResponse.json({
    id: r.id,
    title: r.title,
    content: r.content,
    tags: r.tags ?? [],
    incident_from: r.incidentFrom,
    incident_to: r.incidentTo,
    release_date: r.releaseDate,
    status: r.status,
    thumbnail_url: r.thumbnailUrl,
    author,
    via: r.createdVia,
    created_at: new Date(r.createdAt).toISOString(),
    updated_at: new Date(r.updatedAt).toISOString(),
    can_write: c.writer,
  })
}

/** PATCH /api/case-studies/{id} - any of the POST fields; writers only. status "trash" removes it from the list, "draft" or "published" brings it back. */
export async function PATCH(request: Request, ctx: Ctx) {
  const c = await caseStudyCaller(request)
  if (c.error) return c.error
  if (!c.writer) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const { id } = await ctx.params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const parsed = readCaseStudyInput((await request.json().catch(() => ({}))) as Record<string, unknown>, false)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const [cur] = await db.select({ from: caseStudies.incidentFrom, to: caseStudies.incidentTo }).from(caseStudies).where(eq(caseStudies.id, id)).limit(1)
  if (!cur) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const d = parsed.data
  const from = d.incidentFrom !== undefined ? d.incidentFrom : cur.from
  const to = d.incidentTo !== undefined ? d.incidentTo : cur.to
  if (from && to && to < from) return NextResponse.json({ error: 'The event ends before it starts' }, { status: 400 })
  const fields = { ...d }
  delete fields.createdVia
  await db.update(caseStudies).set({ ...fields, updatedAt: new Date() }).where(eq(caseStudies.id, id))
  return NextResponse.json({ ok: true })
}
