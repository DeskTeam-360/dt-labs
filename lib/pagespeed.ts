import { and, desc, eq, gt, lt } from 'drizzle-orm'

import { db } from '@/lib/db'
import { pagespeedResults } from '@/lib/db/schema'
import { assertPublicUrl } from '@/lib/web-screenshot'

export type Strategy = 'mobile' | 'desktop'
export type PageSpeed = { strategy: Strategy; score: number; lcpMs: number | null; clsMilli: number | null; tbtMs: number | null; fcpMs: number | null; measuredAt: Date }

/** A measurement made within this time is reused, so pressing "Run automatic checks again" does not measure (and fill the trend) again. */
const REUSE_HOURS = 12
const TIMEOUT_MS = 90000

type Lighthouse = { categories?: { performance?: { score?: number | null } }; audits?: Record<string, { numericValue?: number }> }

/** One measurement of a page by Google's PageSpeed Insights (Lighthouse). The key is optional but without it Google allows very few requests. */
async function runOnce(url: string, strategy: Strategy): Promise<{ result: Omit<PageSpeed, 'measuredAt'> } | { error: string }> {
  try {
    await assertPublicUrl(url)
    const q = new URLSearchParams({ url, strategy, category: 'performance' })
    if (process.env.PAGESPEED_API_KEY) q.set('key', process.env.PAGESPEED_API_KEY)
    const res = await fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${q.toString()}`, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' })
    if (res.status === 429) return { error: 'Google PageSpeed refused the request (too many). Set PAGESPEED_API_KEY on the server.' }
    if (!res.ok) return { error: `Google PageSpeed answered HTTP ${res.status}` }
    const j = (await res.json()) as { lighthouseResult?: Lighthouse }
    const lh = j.lighthouseResult
    const score = lh?.categories?.performance?.score
    if (typeof score !== 'number') return { error: 'Google PageSpeed sent no score for this page' }
    const a = lh?.audits ?? {}
    const n = (id: string) => (typeof a[id]?.numericValue === 'number' ? Math.round(a[id].numericValue as number) : null)
    const cls = a['cumulative-layout-shift']?.numericValue
    return { result: { strategy, score: Math.round(score * 100), lcpMs: n('largest-contentful-paint'), clsMilli: typeof cls === 'number' ? Math.round(cls * 1000) : null, tbtMs: n('total-blocking-time'), fcpMs: n('first-contentful-paint') } }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'PageSpeed could not be measured' }
  }
}

/**
 * Mobile and desktop score of a website's address, kept in the table so the score can be followed month by month.
 * Returns the newest measurement of each (a recent one is reused), the one before it, and the reason when one could not be made.
 */
export async function measurePageSpeed(websiteId: string, url: string): Promise<{
  current: Partial<Record<Strategy, PageSpeed>>
  previous: Partial<Record<Strategy, PageSpeed>>
  error: string | null
}> {
  const current: Partial<Record<Strategy, PageSpeed>> = {}
  const previous: Partial<Record<Strategy, PageSpeed>> = {}
  let error: string | null = null
  const since = new Date(Date.now() - REUSE_HOURS * 3600000)

  await Promise.all(
    (['mobile', 'desktop'] as Strategy[]).map(async (strategy) => {
      const [recent] = await db.select().from(pagespeedResults).where(and(eq(pagespeedResults.websiteId, websiteId), eq(pagespeedResults.strategy, strategy), gt(pagespeedResults.measuredAt, since))).orderBy(desc(pagespeedResults.measuredAt)).limit(1)
      let at: Date
      if (recent) {
        current[strategy] = { strategy, score: recent.score, lcpMs: recent.lcpMs, clsMilli: recent.clsMilli, tbtMs: recent.tbtMs, fcpMs: recent.fcpMs, measuredAt: recent.measuredAt }
        at = recent.measuredAt
      } else {
        // One more try when the first fails: Lighthouse sometimes cannot finish on a slow page.
        let r = await runOnce(url, strategy)
        if ('error' in r) r = await runOnce(url, strategy)
        if ('error' in r) {
          error = r.error
          return
        }
        const [row] = await db.insert(pagespeedResults).values({ websiteId, url, ...r.result }).returning()
        current[strategy] = { ...r.result, measuredAt: row.measuredAt }
        at = row.measuredAt
      }
      const [prev] = await db.select().from(pagespeedResults).where(and(eq(pagespeedResults.websiteId, websiteId), eq(pagespeedResults.strategy, strategy), lt(pagespeedResults.measuredAt, new Date(at.getTime() - REUSE_HOURS * 3600000)))).orderBy(desc(pagespeedResults.measuredAt)).limit(1)
      if (prev) previous[strategy] = { strategy, score: prev.score, lcpMs: prev.lcpMs, clsMilli: prev.clsMilli, tbtMs: prev.tbtMs, fcpMs: prev.fcpMs, measuredAt: prev.measuredAt }
    })
  )
  return { current, previous, error }
}
