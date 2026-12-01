import { eq } from 'drizzle-orm'

import { db } from '@/lib/db'
import { crawlSessions } from '@/lib/db/schema'
import { assertPublicUrl } from '@/lib/web-screenshot'

/** The images a crawl met: address -> the pages that show it. Filled while the pages are read, looked at once the crawl is done. */
export type ImageUsers = Map<string, Set<string>>

export type BrokenImage = { url: string; status: number | null; error: string | null; pages: string[] }

const MAX_IMAGES = 400
const CONCURRENCY = 8
const TIMEOUT_MS = 8000
const TOTAL_BUDGET_MS = 90_000
const PAGES_PER_IMAGE = 5

/** Adds the addresses of the <img> tags of a page (lazy-load attributes too) to the list. */
export function collectImages(html: string, pageUrl: string, into: ImageUsers): void {
  const re = /<img\b[^>]*?\s(?:src|data-src|data-lazy-src)\s*=\s*["']([^"']+)["']/gi
  let m: RegExpExecArray | null
  let perPage = 0
  while ((m = re.exec(html)) !== null && perPage < 150) {
    const raw = m[1].trim()
    if (!raw || /^(data|blob|javascript):/i.test(raw)) continue
    try {
      const u = new URL(raw, pageUrl)
      if (u.protocol !== 'http:' && u.protocol !== 'https:') continue
      u.hash = ''
      const key = u.href
      let pages = into.get(key)
      if (!pages) {
        if (into.size >= MAX_IMAGES * 4) continue
        pages = new Set<string>()
        into.set(key, pages)
      }
      if (pages.size < PAGES_PER_IMAGE) pages.add(pageUrl)
      perPage++
    } catch {
      /* not an address */
    }
  }
}

async function probe(url: string): Promise<{ status: number | null; error: string | null }> {
  try {
    await assertPublicUrl(url)
    const opts = { redirect: 'follow' as const, signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'user-agent': 'DeskTeam360-Crawler/1.0', accept: 'image/*,*/*;q=0.8' } }
    let res = await fetch(url, { ...opts, method: 'HEAD' })
    // Some servers refuse HEAD: ask for the first byte instead before calling the image broken.
    if (res.status === 405 || res.status === 403 || res.status === 501 || res.status === 400) {
      res = await fetch(url, { ...opts, method: 'GET', headers: { ...opts.headers, range: 'bytes=0-0' } })
    }
    return { status: res.status, error: null }
  } catch (e) {
    return { status: null, error: e instanceof Error ? e.message : 'could not be reached' }
  }
}

/** Looks at the images of a finished crawl (own site first, at most 400) and keeps the ones that do not load on the crawl. */
export async function checkCrawlImages(sessionId: string, images: ImageUsers, siteHost: string): Promise<{ checked: number; broken: number }> {
  const sameHost = (u: string) => {
    try {
      return new URL(u).hostname.replace(/^www\./, '') === siteHost.replace(/^www\./, '')
    } catch {
      return false
    }
  }
  const all = [...images.keys()]
  const urls = [...all.filter(sameHost), ...all.filter((u) => !sameHost(u))].slice(0, MAX_IMAGES)

  const broken: BrokenImage[] = []
  let next = 0
  let looked = 0
  // A slow site must not hold the crawl for long: after this the rest is left unchecked and the count shows how many were looked at.
  const deadline = Date.now() + TOTAL_BUDGET_MS
  const worker = async () => {
    while (next < urls.length && Date.now() < deadline) {
      const url = urls[next++]
      const r = await probe(url)
      looked++
      if (r.error !== null || (r.status !== null && r.status >= 400)) broken.push({ url, status: r.status, error: r.error, pages: [...(images.get(url) ?? [])] })
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, urls.length) }, worker))

  broken.sort((a, b) => b.pages.length - a.pages.length || a.url.localeCompare(b.url))
  await db.update(crawlSessions).set({ brokenImages: broken.slice(0, 200), imagesChecked: looked }).where(eq(crawlSessions.id, sessionId))
  return { checked: looked, broken: broken.length }
}
