import { desc, eq, type SQL } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { auth } from '@/auth'
import { apiUnauthorized, getApiUser, isTeamRole } from '@/lib/api-auth'
import { db, maintenanceReports } from '@/lib/db'
import { createMaintenanceReport, shareUrls } from '@/lib/maintenance-report'

export const dynamic = 'force-dynamic'
// Measuring PageSpeed (Google) takes up to a minute or two; the automatic checks wait for it.
export const maxDuration = 180

async function staff() {
  const session = await auth()
  if (!session?.user?.id) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  if (((session.user as { role?: string }).role ?? '').toLowerCase() === 'customer') return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { userId: session.user.id }
}

/** GET /api/maintenance-reports?website_id=...|company_id=... - the history of reports, newest first (staff). */
export async function GET(request: Request) {
  // The signed-in team, or an API key with `maintenance:read`.
  const me = await getApiUser(request, 'maintenance:read')
  if (!me) return apiUnauthorized(request)
  if (!isTeamRole(me.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const q = new URL(request.url).searchParams
  const websiteId = q.get('website_id')
  const companyId = q.get('company_id')
  const crawlId = q.get('crawl_session_id')
  if (!websiteId && !companyId && !crawlId) return NextResponse.json({ error: 'website_id, company_id or crawl_session_id is required' }, { status: 400 })
  const where: SQL = crawlId ? eq(maintenanceReports.crawlSessionId, crawlId) : websiteId ? eq(maintenanceReports.websiteId, websiteId) : eq(maintenanceReports.companyId, companyId as string)
  const rows = await db.select().from(maintenanceReports).where(where).orderBy(desc(maintenanceReports.periodDate), desc(maintenanceReports.createdAt)).limit(200)
  return NextResponse.json({
    data: rows.map((r) => ({
      id: r.id,
      website_id: r.websiteId,
      template_key: r.templateKey,
      template_name: r.templateName,
      period_date: r.periodDate,
      status: r.status,
      shared: !!r.shareToken,
      ...shareUrls(r.shareToken, r.status, request),
      created_at: r.createdAt?.toISOString() ?? '',
    })),
  })
}

/** POST /api/maintenance-reports { website_id, template: the template key, for example 'weekly' } - starts a report and fills what the system can. */
export async function POST(request: Request) {
  const s = await staff()
  if (s.error) return s.error
  const b = (await request.json().catch(() => ({}))) as { website_id?: unknown; template?: unknown; crawl_session_id?: unknown }
  const websiteId = String(b.website_id ?? '')
  const template = String(b.template ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(websiteId)) return NextResponse.json({ error: 'Invalid website' }, { status: 400 })
  if (!/^[a-z0-9-]{1,30}$/.test(template)) return NextResponse.json({ error: 'Invalid template' }, { status: 400 })
  const crawl = String(b.crawl_session_id ?? '')
  if (crawl && !/^[0-9a-f-]{36}$/i.test(crawl)) return NextResponse.json({ error: 'Invalid crawl' }, { status: 400 })
  const res = await createMaintenanceReport({ websiteId, templateKey: template, userId: s.userId as string, crawlSessionId: crawl || undefined })
  if ('error' in res) return NextResponse.json({ error: res.error }, { status: 404 })
  return NextResponse.json({ ok: true, id: res.report.id })
}
