import { eq } from 'drizzle-orm'

import { companyWebsites, crawlPages, crawlSessions, db } from '@/lib/db'
import { pathKey } from '@/lib/sample-paths'
import { captureAndSave } from '@/lib/web-capture-store'

const DEVICES: ('desktop' | 'mobile')[] = ['desktop', 'mobile']

type PageLite = { url: string; depth: number | null; status: string | null; httpStatusCode: number | null; contentType: string | null }

const pathOf = (url: string) => {
  try {
    return pathKey(new URL(url).pathname)
  } catch {
    return ''
  }
}

export const isHomePage = (p: { url: string; depth: number | null }) => {
  try {
    return p.depth === 0 || new URL(p.url).pathname === '/'
  } catch {
    return p.depth === 0
  }
}
/** Pages a customer does not care to see in a sample: login, account and checkout pages, and addresses with a query (pagination, filters). */
const NOT_FOR_SAMPLES = /(^|\/)(wp-login(\.php)?|wp-admin|log-?in|sign-?in|sign-?up|register|my-account|account|lost-password|reset-password|cart|checkout|thank-?you)(\/|$)/i
export const isSamplePage = (p: { url: string }) => {
  try {
    const u = new URL(p.url)
    return !u.search && !NOT_FOR_SAMPLES.test(u.pathname)
  } catch {
    return false
  }
}
/** Pages that opened fine and are real web pages: the ones worth a picture. */
export const isCapturablePage = (p: PageLite) => p.status === 'completed' && (p.httpStatusCode ?? 200) < 400 && (!p.contentType || p.contentType.includes('html'))

/**
 * When a crawl that was asked to finish with pictures is done: the homepage and/or some random inner pages (never the homepage twice),
 * whole page, desktop and mobile, saved under the name of whoever started the crawl. A page that fails is skipped, the rest go on.
 * Returns how many pictures were taken.
 */
export async function captureAfterCrawl(sessionId: string): Promise<number> {
  const [session] = await db.select().from(crawlSessions).where(eq(crawlSessions.id, sessionId)).limit(1)
  if (!session || !session.startedBy || (!session.screenshotHomepage && session.screenshotRandomCount <= 0)) return 0

  const pages = (await db.select().from(crawlPages).where(eq(crawlPages.crawlSessionId, sessionId))) as PageLite[]
  const usable = pages.filter(isCapturablePage)
  const home = usable.filter(isHomePage).sort((a, b) => (a.depth ?? 0) - (b.depth ?? 0))[0]
  // The pages the website was set up to always show come first (when inner pages were asked for at all); random ones fill what is left of the count.
  const [site] = await db.select({ url: companyWebsites.url, paths: companyWebsites.samplePaths }).from(companyWebsites).where(eq(companyWebsites.id, session.companyWebsiteId)).limit(1)
  const fixed: string[] = []
  if (session.screenshotRandomCount > 0) {
    for (const path of site?.paths ?? []) {
      const inCrawl = usable.find((p) => !isHomePage(p) && pathOf(p.url) === pathKey(path))
      if (inCrawl) fixed.push(inCrawl.url)
      else if (site?.url) {
        try {
          fixed.push(new URL(path, site.url).href)
        } catch {
          /* an unusable address: skipped */
        }
      }
    }
  }
  const inner = usable.filter((p) => !isHomePage(p) && isSamplePage(p) && !fixed.includes(p.url))
  const pick = [...inner].sort(() => Math.random() - 0.5).slice(0, Math.max(0, session.screenshotRandomCount - fixed.length))
  const urls = [...(session.screenshotHomepage && home ? [home.url] : []), ...fixed, ...pick.map((p) => p.url)]

  let taken = 0
  for (const url of urls) {
    for (const device of DEVICES) {
      try {
        await captureAndSave({ userId: session.startedBy, url, device, fullPage: true, crawlSessionId: sessionId })
        taken++
      } catch (e) {
        console.error(`[Crawl] screenshot of ${url} (${device}) failed:`, (e as Error).message)
      }
    }
  }
  console.log(`[Crawl] Session ${sessionId}: ${taken} screenshot(s) taken after the crawl`)
  return taken
}
