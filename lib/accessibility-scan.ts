import fs from 'node:fs'
import path from 'node:path'

import { and, desc, eq, gt, lt } from 'drizzle-orm'
import { chromium } from 'playwright-core'

import { db } from '@/lib/db'
import { accessibilityScans } from '@/lib/db/schema'
import { assertPublicUrl } from '@/lib/web-screenshot'

export type AdaImpact = 'critical' | 'serious' | 'moderate' | 'minor'
export type AdaViolation = { id: string; impact: AdaImpact | null; help: string; nodes: number }
export type AdaPage = { url: string; violations: AdaViolation[]; critical: number; serious: number; moderate: number; minor: number; scannedAt: Date }

/** A scan made within this time is reused, so "Run automatic checks again" does not scan (and fill the history) again. */
const REUSE_HOURS = 12
const NAV_TIMEOUT_MS = 30000
const MAX_PAGES = 4

let axeSource: string | null = null
const axe = () => (axeSource ??= fs.readFileSync(path.join(process.cwd(), 'node_modules', 'axe-core', 'axe.min.js'), 'utf8'))

type AxeResult = { violations: { id: string; impact?: string | null; help: string; nodes: unknown[] }[] }

/** One scan at a time on this server: a browser per scan is heavy. */
let chain: Promise<unknown> = Promise.resolve()
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const run = chain.then(work, work)
  chain = run.catch(() => undefined)
  return run
}

/** Runs axe-core (WCAG 2.0 and 2.1, levels A and AA) on each address. A page that cannot be opened is skipped; the reason is returned. */
export async function scanPages(urls: string[]): Promise<{ pages: { url: string; violations: AdaViolation[] }[]; error: string | null }> {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] }).catch(() => null)
  if (!browser) return { pages: [], error: 'The browser for scans is not installed on the server' }
  const pages: { url: string; violations: AdaViolation[] }[] = []
  let error: string | null = null
  try {
    for (const url of urls) {
      try {
        const first = await assertPublicUrl(url)
        const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: false, serviceWorkers: 'block', reducedMotion: 'reduce' })
        // The page's own requests are held to the same rule as the address itself, so a public page cannot lead the browser into the internal network.
        const okHosts = new Set<string>([first.hostname])
        await context.route('**/*', async (route) => {
          const u = new URL(route.request().url())
          if (u.protocol === 'data:' || u.protocol === 'blob:' || u.protocol === 'about:') return route.continue()
          try {
            if (!okHosts.has(u.hostname)) {
              await assertPublicUrl(u.toString())
              okHosts.add(u.hostname)
            }
            return route.continue()
          } catch {
            return route.abort('blockedbyclient')
          }
        })
        const page = await context.newPage()
        await page.goto(first.toString(), { waitUntil: 'load', timeout: NAV_TIMEOUT_MS })
        await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined)
        await page.addScriptTag({ content: axe() })
        const result = (await page.evaluate(`axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }, resultTypes: ['violations'] })`)) as AxeResult
        pages.push({
          url,
          violations: result.violations.map((v) => ({
            id: v.id,
            impact: (['critical', 'serious', 'moderate', 'minor'] as const).find((i) => i === v.impact) ?? null,
            help: v.help.slice(0, 200),
            nodes: v.nodes.length,
          })),
        })
        await context.close()
      } catch (e) {
        error = e instanceof Error ? e.message : 'A page could not be scanned'
      }
    }
  } finally {
    await browser.close().catch(() => undefined)
  }
  return { pages, error }
}

const count = (v: AdaViolation[], impact: AdaImpact) => v.filter((x) => x.impact === impact).reduce((n, x) => n + x.nodes, 0)

/**
 * The accessibility scan of a website: its homepage and the pages set as its sample pages (at most four), kept so it can be followed over time.
 * Returns the newest scan of each page (a recent one is reused), the total of the scan before it, and the reason when something could not be scanned.
 */
export async function scanWebsiteAccessibility(websiteId: string, siteUrl: string, samplePaths: string[]): Promise<{ pages: AdaPage[]; previousSeriousTotal: number | null; previousAt: Date | null; error: string | null }> {
  const urls: string[] = [siteUrl]
  for (const p of samplePaths ?? []) {
    try {
      urls.push(new URL(p, siteUrl).href)
    } catch {
      /* an unusable path: skipped */
    }
  }
  const wanted = [...new Set(urls)].slice(0, MAX_PAGES)

  const since = new Date(Date.now() - REUSE_HOURS * 3600000)
  const result: AdaPage[] = []
  const missing: string[] = []
  for (const url of wanted) {
    const [recent] = await db.select().from(accessibilityScans).where(and(eq(accessibilityScans.websiteId, websiteId), eq(accessibilityScans.url, url), gt(accessibilityScans.scannedAt, since))).orderBy(desc(accessibilityScans.scannedAt)).limit(1)
    if (recent) result.push({ url, violations: recent.violations ?? [], critical: recent.critical, serious: recent.serious, moderate: recent.moderate, minor: recent.minor, scannedAt: recent.scannedAt })
    else missing.push(url)
  }

  let error: string | null = null
  if (missing.length > 0) {
    const scanned = await oneAtATime(() => scanPages(missing))
    error = scanned.error
    for (const p of scanned.pages) {
      const row = { critical: count(p.violations, 'critical'), serious: count(p.violations, 'serious'), moderate: count(p.violations, 'moderate'), minor: count(p.violations, 'minor') }
      const [saved] = await db.insert(accessibilityScans).values({ websiteId, url: p.url, violations: p.violations, ...row }).returning()
      result.push({ url: p.url, violations: p.violations, ...row, scannedAt: saved.scannedAt })
    }
  }

  // The scan before this one (of the homepage), to say whether it got better or worse.
  const homepage = result.find((r) => r.url === siteUrl)
  let previousSeriousTotal: number | null = null
  let previousAt: Date | null = null
  if (homepage) {
    const [prev] = await db.select().from(accessibilityScans).where(and(eq(accessibilityScans.websiteId, websiteId), eq(accessibilityScans.url, siteUrl), lt(accessibilityScans.scannedAt, new Date(homepage.scannedAt.getTime() - REUSE_HOURS * 3600000)))).orderBy(desc(accessibilityScans.scannedAt)).limit(1)
    if (prev) {
      previousSeriousTotal = prev.critical + prev.serious
      previousAt = prev.scannedAt
    }
  }
  return { pages: result, previousSeriousTotal, previousAt, error }
}
