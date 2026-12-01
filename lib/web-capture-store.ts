import { eq } from 'drizzle-orm'

import { companies, companyWebsites, crawlSessions, db, screenshots } from '@/lib/db'
import { deleteObject, getPublicUrl, uploadBuffer } from '@/lib/storage-idrive'
import { CaptureError,captureWebsite } from '@/lib/web-screenshot'

export type SavedCapture = { row: typeof screenshots.$inferSelect; unloadedImages: number }

const slug = (s: string, max = 40) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max)

/**
 * Where a capture is kept in the storage. A picture taken for a crawl goes in folders that can be browsed and cleaned up:
 *  screenshots/maintenance/<company>/<domain>/<year-month>/crawl-<id>/<home|page>-<device>-<time>.png
 * A manual capture goes in screenshots/manual/web-<domain>-<device>-<time>.png, and one made for a ticket keeps screenshots/web-<domain>-<device>-<time>.png.
 * Pictures taken before this stay where they are; their address is saved with them.
 */
async function buildCapturePath(p: { finalUrl: string; host: string; device: string; stamp: string; crawlSessionId: string | null; ticketId: number | null; after?: boolean }): Promise<string> {
  const u = new URL(p.finalUrl)
  const path = u.pathname.replace(/\/+$/, '')
  const page = path === '' ? 'home' : slug(path.split('/').filter(Boolean).slice(-2).join('-') || 'page', 40) || 'page'
  const month = p.stamp.slice(0, 7)
  const time = p.stamp.slice(11, 19)
  const file = `${page}-${p.device}-${time}.png`

  if (p.crawlSessionId) {
    const [row] = await db
      .select({ company: companies.name })
      .from(crawlSessions)
      .innerJoin(companyWebsites, eq(crawlSessions.companyWebsiteId, companyWebsites.id))
      .innerJoin(companies, eq(companyWebsites.companyId, companies.id))
      .where(eq(crawlSessions.id, p.crawlSessionId))
      .limit(1)
    return `screenshots/maintenance/${slug(row?.company ?? '') || 'company'}/${p.host}/${month}/crawl-${p.crawlSessionId.slice(0, 8)}/${p.after ? 'after/' : ''}${file}`
  }
  // One made for a ticket keeps the flat name it always had; a manual capture (no crawl, no ticket) goes in screenshots/manual.
  if (p.ticketId) return `screenshots/web-${p.host}-${p.device}-${p.stamp}.png`
  return `screenshots/manual/web-${p.host}-${p.device}-${p.stamp}.png`
}

/** Takes the picture of a page and keeps it with the other screenshots (file in storage plus a row). Throws CaptureError when it cannot. */
export async function captureAndSave(params: {
  userId: string
  url: string
  device: 'desktop' | 'mobile'
  fullPage: boolean
  waitSeconds?: number
  ticketId?: number | null
  /** Set for a picture taken for a crawl: it is tagged so the crawl can list it. */
  crawlSessionId?: string | null
  /** A picture taken again after the updates of a maintenance: kept apart from the crawl's own pictures (tag after-crawl, folder after). */
  phase?: 'after'
}): Promise<SavedCapture> {
  const shot = await captureWebsite(params.url, { device: params.device, fullPage: params.fullPage, waitSeconds: params.waitSeconds })
  const host = new URL(shot.finalUrl).hostname.replace(/[^a-z0-9.-]/gi, '-')
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const filePath = await buildCapturePath({ finalUrl: shot.finalUrl, host, device: params.device, stamp, crawlSessionId: params.crawlSessionId ?? null, ticketId: params.ticketId ?? null, after: params.phase === 'after' })
  const { url: uploaded, error: uploadError } = await uploadBuffer(filePath, shot.png, 'image/png')
  if (uploadError) throw new CaptureError(uploadError, 500)

  const tags = ['web-capture', `device:${params.device}`]
  if (params.crawlSessionId) tags.push(params.phase === 'after' ? `after-crawl:${params.crawlSessionId}` : `crawl:${params.crawlSessionId}`, `src:${params.url.slice(0, 500)}`)
  const [row] = await db
    .insert(screenshots)
    .values({
      userId: params.userId,
      fileName: filePath.split('/').pop() as string,
      filePath,
      fileUrl: uploaded ?? getPublicUrl(filePath),
      fileSize: shot.png.length,
      mimeType: 'image/png',
      ticketId: params.ticketId ?? null,
      title: shot.title.slice(0, 255),
      description: shot.finalUrl,
      tags,
    })
    .returning()
  return { row, unloadedImages: shot.unloadedImages }
}

/** Removes a picture made by a capture (the row and its file), so a bad one can be taken again. Only pictures tagged web-capture. */
export async function deleteWebCapture(id: string): Promise<'deleted' | 'not_found' | 'not_a_capture'> {
  const [row] = await db.select().from(screenshots).where(eq(screenshots.id, id)).limit(1)
  if (!row) return 'not_found'
  if (!(row.tags ?? []).includes('web-capture')) return 'not_a_capture'
  await db.delete(screenshots).where(eq(screenshots.id, id))
  await deleteObject(row.filePath).catch(() => undefined)
  return 'deleted'
}
