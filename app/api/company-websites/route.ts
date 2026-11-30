import { desc, eq, isNull, or } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { auth } from '@/auth'
import { db } from '@/lib/db'
import { companyWebsites, wpSites } from '@/lib/db'
import { normalizeSamplePaths } from '@/lib/sample-paths'
import { evaluateWpSite } from '@/lib/wp-health'
import { siteMatchKey } from '@/lib/wp-monitor'

/** GET /api/company-websites?company_id=... */
export async function GET(request: Request) {
  const session = await auth()
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const companyId = searchParams.get('company_id')
  const isPrimary = searchParams.get('is_primary')

  let rows = await db.select().from(companyWebsites)

  if (companyId) {
    rows = rows.filter((r) => r.companyId === companyId)
  }
  if (isPrimary !== null && isPrimary !== undefined) {
    rows = rows.filter((r) => r.isPrimary === (isPrimary === 'true'))
  }

  rows.sort((a, b) => {
    if ((a.isPrimary ? 1 : 0) !== (b.isPrimary ? 1 : 0)) return (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0)
    const da = a.createdAt ? new Date(a.createdAt).getTime() : 0
    const db2 = b.createdAt ? new Date(b.createdAt).getTime() : 0
    return db2 - da
  })


  // A website that is also a monitored WordPress site (matched on its address) comes with how that site is doing. Staff only: no customer sees it.
  const role = ((session.user as { role?: string }).role ?? '').toLowerCase()
  const wpByKey = new Map<string, typeof wpSites.$inferSelect>()
  if (companyId && role !== 'customer') {
    const wpRows = await db.select().from(wpSites).where(or(eq(wpSites.companyId, companyId), isNull(wpSites.companyId)))
    for (const w of wpRows) wpByKey.set(siteMatchKey(w.siteUrl), w)
  }
  const data = rows.map((r) => ({
    id: r.id,
    company_id: r.companyId,
    url: r.url,
    title: r.title,
    description: r.description,
    is_primary: r.isPrimary ?? false,
    sample_paths: r.samplePaths ?? [],
    created_at: r.createdAt ? new Date(r.createdAt).toISOString() : '',
    updated_at: r.updatedAt ? new Date(r.updatedAt).toISOString() : '',
    wp_site: (() => {
      const w = wpByKey.get(siteMatchKey(r.url))
      if (!w) return null
      const h = evaluateWpSite(w.lastSeenAt, w.lastReport as Record<string, unknown> | null)
      return { id: w.id, site_url: w.siteUrl, registered_to_company: w.companyId === companyId, health: h.level, problems: h.problems, facts: h.facts }
    })(),
  }))

  return NextResponse.json({ data })
}

/** POST /api/company-websites */
export async function POST(request: Request) {
  const session = await auth()
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await request.json()
  const { company_id, url, title, description, is_primary, sample_paths } = body

  if (!company_id || !url) {
    return NextResponse.json({ error: 'company_id and url are required' }, { status: 400 })
  }

  if (is_primary) {
    await db
      .update(companyWebsites)
      .set({ isPrimary: false })
      .where(eq(companyWebsites.companyId, company_id))
  }

  const [row] = await db
    .insert(companyWebsites)
    .values({
      companyId: company_id,
      url,
      title: title || null,
      description: description || null,
      isPrimary: is_primary || false,
      samplePaths: normalizeSamplePaths(sample_paths),
    })
    .returning()

  if (!row) {
    return NextResponse.json({ error: 'Failed to create' }, { status: 500 })
  }

  return NextResponse.json({
    data: {
      id: row.id,
      company_id: row.companyId,
      url: row.url,
      title: row.title,
      description: row.description,
      is_primary: row.isPrimary ?? false,
      sample_paths: row.samplePaths ?? [],
      created_at: row.createdAt ? new Date(row.createdAt).toISOString() : '',
      updated_at: row.updatedAt ? new Date(row.updatedAt).toISOString() : '',
    },
    success: true,
  }, { status: 201 })
}
