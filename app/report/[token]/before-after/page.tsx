import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import SharedReportView, { type ViewData } from '@/components/content/maintenance/SharedReportView'
import { loadSharedMaintenanceReport } from '@/lib/maintenance-report'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: { absolute: 'Before and after the update' }, robots: { index: false, follow: false }, other: { 'color-scheme': 'light' } }

/** The same share link plus /before-after: only the before and after pictures of the update, nothing else of the report is sent to the page. */
export default async function SharedBeforeAfterPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const data = await loadSharedMaintenanceReport(token)
  if (!data) notFound()
  const comparison = data.comparison.flatMap((c) => (c.after ? [{ title: c.title, device: c.device, before: c.before, after: c.after }] : []))
  if (comparison.length === 0) notFound()
  const { report, header, branding } = data
  const view: ViewData = {
    branding: { ...branding, title: 'Before and after the update', subtitle: [header.company_name, header.website_url].filter(Boolean).join(' · ') },
    meta: { company: header.company_name, website: header.website_url, date: report.periodDate, developer: null, wp: null, php: null },
    sections: [],
    shots: [],
    updates: [],
    comparison,
    conclusion: '',
    beforeAfterOnly: true,
  }
  return <SharedReportView data={view} />
}
