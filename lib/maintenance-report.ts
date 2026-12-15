import { randomBytes } from 'crypto'
import { and, desc, eq, isNotNull, lt, sql } from 'drizzle-orm'
import { connect } from 'tls'

import { scanWebsiteAccessibility } from '@/lib/accessibility-scan'
import { isHomePage } from '@/lib/crawl-auto-screenshots'
import {
  companies,
  companyWebsites,
  crawlPages,
  crawlSessions,
  db,
  maintenanceReportItems,
  maintenanceReports,
  maintenanceTemplateItems,
  maintenanceTemplates,
  screenshots,
  users,
  wpSites,
} from '@/lib/db'
import { domainExpiry } from '@/lib/domain-expiry'
import { lookupEmailAuth } from '@/lib/email-auth-dns'
import { NEED_CHECK, resolveBranding } from '@/lib/maintenance-sources'
import { cleanPageTitle } from '@/lib/page-title'
import { measurePageSpeed } from '@/lib/pagespeed'
import { phpSupport } from '@/lib/php-eol'
import { captureAndSave, deleteWebCapture } from '@/lib/web-capture-store'
import { assertPublicUrl } from '@/lib/web-screenshot'
import { evaluateWpSite, wfSeverityLabel } from '@/lib/wp-health'
import { siteMatchKey } from '@/lib/wp-monitor'

export const MAINTENANCE_TEMPLATE_KEYS = ['weekly', 'monthly'] as const
/** A crawl older than this is not used to fill the picture and link items (it would describe an old site). */
const CRAWL_MAX_AGE_DAYS = 14
const SAMPLE_PAGES = 3
/** The lowest PageSpeed score that is fine; below it the item is a problem. */
const PAGESPEED_TARGET = 70
/** A domain that expires within this many days is a problem to fix now. */
const DOMAIN_WARN_DAYS = 60

type ItemRow = typeof maintenanceReportItems.$inferSelect
type Fill = { status: string | null; note?: string | null; link?: string | null }

const today = () => new Date().toISOString().slice(0, 10)
const fmtDate = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Jakarta' })

export async function createMaintenanceReport(params: { websiteId: string; templateKey: string; userId: string; crawlSessionId?: string }) {
  const [website] = await db.select().from(companyWebsites).where(eq(companyWebsites.id, params.websiteId)).limit(1)
  if (!website) return { error: 'Website not found' as const }
  const [doneCrawl] = await db
    .select({ id: crawlSessions.id })
    .from(crawlSessions)
    .where(and(eq(crawlSessions.companyWebsiteId, website.id), eq(crawlSessions.status, 'completed'), ...(params.crawlSessionId ? [eq(crawlSessions.id, params.crawlSessionId)] : [])))
    .orderBy(desc(crawlSessions.createdAt))
    .limit(1)
  if (!doneCrawl) return { error: 'Crawl this website first, a maintenance report needs a finished crawl' as const }
  const [tpl] = await db.select().from(maintenanceTemplates).where(eq(maintenanceTemplates.key, params.templateKey)).limit(1)
  if (!tpl || !tpl.isActive) return { error: 'Template not found' as const }
  const items = await db.select().from(maintenanceTemplateItems).where(eq(maintenanceTemplateItems.templateId, tpl.id)).orderBy(maintenanceTemplateItems.pos)

  const [report] = await db
    .insert(maintenanceReports)
    .values({ websiteId: website.id, companyId: website.companyId, crawlSessionId: doneCrawl.id, templateKey: tpl.key, templateName: tpl.name, developerId: params.userId, createdBy: params.userId })
    .returning()
  if (items.length > 0) {
    await db.insert(maintenanceReportItems).values(items.map((i) => ({ reportId: report.id, pos: i.pos, section: i.section, label: i.label, options: i.options, source: i.source })))
  }
  await fillAutoItems(report.id)
  return { report }
}

// ---------- automatic checks ----------

async function checkSsl(host: string): Promise<{ ok: boolean; validTo: Date | null; error: string | null }> {
  return new Promise((resolve) => {
    const socket = connect({ host, port: 443, servername: host, rejectUnauthorized: false, timeout: 8000 }, () => {
      const cert = socket.getPeerCertificate()
      const authorized = socket.authorized
      const validTo = cert?.valid_to ? new Date(cert.valid_to) : null
      socket.end()
      const expired = validTo ? validTo.getTime() < Date.now() : false
      resolve({ ok: authorized && !expired, validTo, error: authorized ? (expired ? 'expired' : null) : String(socket.authorizationError ?? 'not trusted') })
    })
    socket.on('error', (e) => resolve({ ok: false, validTo: null, error: e.message }))
    socket.on('timeout', () => {
      socket.destroy()
      resolve({ ok: false, validTo: null, error: 'timeout' })
    })
  })
}

async function reachable(url: string): Promise<boolean> {
  try {
    await assertPublicUrl(url)
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'DeskTeam360-Maintenance/1.0' } })
    return res.status < 400
  } catch {
    return false
  }
}

async function domainVariants(siteUrl: string, kind: 'www' | 'https'): Promise<Fill> {
  let host: string
  try {
    host = new URL(siteUrl).hostname.replace(/^www\./i, '')
  } catch {
    return { status: null }
  }
  const variants = kind === 'www' ? [`https://${host}/`, `https://www.${host}/`] : [`http://${host}/`, `https://${host}/`]
  const results = await Promise.all(variants.map(async (v) => ({ v, ok: await reachable(v) })))
  const bad = results.filter((r) => !r.ok)
  return bad.length === 0 ? { status: 'Done', note: 'All variants open (redirects count)' } : { status: 'Problem found', note: `Does not open: ${bad.map((b) => b.v).join(', ')}` }
}

/** The crawl a report is tied to; reports made before the tie was added use the latest crawl of the website. */
async function reportCrawl(report: { crawlSessionId: string | null }, websiteId: string) {
  if (report.crawlSessionId) {
    const [s] = await db.select().from(crawlSessions).where(eq(crawlSessions.id, report.crawlSessionId)).limit(1)
    if (s) return { session: s, ageDays: 0, fresh: true }
  }
  return latestCrawl(websiteId)
}

async function latestCrawl(websiteId: string) {
  const [s] = await db
    .select()
    .from(crawlSessions)
    .where(and(eq(crawlSessions.companyWebsiteId, websiteId), eq(crawlSessions.status, 'completed')))
    .orderBy(desc(crawlSessions.createdAt))
    .limit(1)
  if (!s) return null
  const age = s.createdAt ? (Date.now() - new Date(s.createdAt).getTime()) / 86400000 : 999
  return { session: s, ageDays: age, fresh: age <= CRAWL_MAX_AGE_DAYS }
}

async function crawlShots(sessionId: string) {
  const rows = await db.select().from(screenshots).where(sql`${screenshots.tags} @> ARRAY[${`crawl:${sessionId}`}]::text[]`).orderBy(desc(screenshots.createdAt))
  const pages = await db.select({ url: crawlPages.url, depth: crawlPages.depth, title: crawlPages.title }).from(crawlPages).where(eq(crawlPages.crawlSessionId, sessionId))
  const titleOf = new Map(pages.map((p) => [p.url, p.title?.trim() || '']))
  const homeUrls = new Set(pages.filter(isHomePage).map((p) => p.url))
  return rows.map((r) => {
    const url = (r.tags ?? []).find((t) => t.startsWith('src:'))?.slice(4) ?? r.description ?? ''
    return { url, title: titleOf.get(url) ?? '', device: (r.tags ?? []).includes('device:mobile') ? ('mobile' as const) : ('desktop' as const), file: r.fileUrl, home: homeUrls.has(url) }
  })
}

/** Fills every item that has a source and has not been changed by a person. Items whose data is missing stay empty. */
/** The monitored WordPress site for an address. Only ids and addresses are read to find it; the heavy report JSON of just that one site is loaded after. */
async function findWpSite(url: string) {
  const light = await db.select({ id: wpSites.id, siteUrl: wpSites.siteUrl }).from(wpSites)
  const key = siteMatchKey(url)
  const hit = light.find((w) => siteMatchKey(w.siteUrl) === key)
  if (!hit) return undefined
  const [row] = await db.select().from(wpSites).where(eq(wpSites.id, hit.id)).limit(1)
  return row
}

export async function fillAutoItems(reportId: string): Promise<void> {
  const [report] = await db.select().from(maintenanceReports).where(eq(maintenanceReports.id, reportId)).limit(1)
  if (!report) return
  const [website] = await db.select().from(companyWebsites).where(eq(companyWebsites.id, report.websiteId)).limit(1)
  if (!website) return
  let items = await db.select().from(maintenanceReportItems).where(eq(maintenanceReportItems.reportId, reportId))

  // A report keeps a copy of its template's items. Items nobody has touched take the automatic source the template has now (matched by name),
  // so a source chosen in the template after the report was made still applies.
  const [tpl] = await db.select().from(maintenanceTemplates).where(eq(maintenanceTemplates.key, report.templateKey)).limit(1)
  if (tpl) {
    const tplItems = await db.select().from(maintenanceTemplateItems).where(eq(maintenanceTemplateItems.templateId, tpl.id))
    const byLabel = new Map(tplItems.map((t) => [t.label.trim().toLowerCase(), t]))
    for (const it of items) {
      const t = byLabel.get(it.label.trim().toLowerCase())
      if (t && t.source && !it.edited && it.source !== t.source) {
        await db.update(maintenanceReportItems).set({ source: t.source, options: t.options }).where(eq(maintenanceReportItems.id, it.id))
      }
    }
    items = await db.select().from(maintenanceReportItems).where(eq(maintenanceReportItems.reportId, reportId))
  }
  const todo = items.filter((i) => i.source && !i.edited)
  if (todo.length === 0) return

  // The monitored WordPress site for this address, if there is one.
  const wp = await findWpSite(website.url)
  const crawl = await reportCrawl(report, website.id)
  // What the site reported when the crawl was checked; reports made before that, or crawls never checked, use the latest data.
  const snap = (crawl?.session.wpSnapshot as { facts?: ReturnType<typeof evaluateWpSite>['facts'] } | null | undefined)?.facts ?? null
  const live = wp ? evaluateWpSite(wp.lastSeenAt, wp.lastReport as Record<string, unknown> | null).facts : null
  // A snapshot kept before a field existed does not have it: that field then comes from the latest data instead of being missing.
  type Facts = ReturnType<typeof evaluateWpSite>['facts']
  const facts: Facts | null = snap && live ? ({ ...live, ...snap, wordfence: { ...live.wordfence, ...snap.wordfence }, forms: { ...live.forms, ...(snap.forms ?? {}) } } as Facts) : (snap ?? live)
  const shots = crawl?.fresh ? await crawlShots(crawl.session.id) : []

  let host = ''
  try {
    host = new URL(website.url).hostname
  } catch {
    /* an unusable address: SSL stays empty */
  }

  const fill = async (item: ItemRow): Promise<Fill> => {
    switch (item.source) {
      case 'ssl': {
        if (facts && facts.last_seen_at) {
          const ok = facts.ssl.https && !facts.ssl.expired
          const note = facts.ssl.valid_to ? `Expires On ${fmtDate(new Date(facts.ssl.valid_to))}` : facts.ssl.error
          return { status: ok ? item.options[0] : item.options[1] ?? item.options[0], note }
        }
        if (!host) return { status: null }
        const r = await checkSsl(host)
        return { status: r.ok ? item.options[0] : item.options[1] ?? item.options[0], note: r.validTo ? `Expires On ${fmtDate(r.validTo)}` : r.error }
      }
      case 'plugin_updates': {
        if (!facts || !facts.last_seen_at) return { status: null, note: 'This site is not reporting to WordPress Monitor' }
        if (facts.plugin_updates === 0) return { status: item.options[0] }
        return { status: item.options[1] ?? item.options[0], note: `Not updated: ${facts.plugin_update_list.map((p) => `${p.name}${p.version ? ` ${p.version}` : ''}${p.new_version ? ` -> ${p.new_version}` : ''}`).join(', ')}` }
      }
      case 'malware': {
        if (!facts || !facts.last_seen_at || !facts.wordfence.active || facts.wordfence.open_issues === null) return { status: null, note: 'Wordfence is not reporting for this site' }
        if (facts.wordfence.open_issues === 0) return { status: item.options[0] }
        // The most serious first, each with its level (this note stays inside the team).
        const worst = [...facts.wordfence.issues].sort((a, b) => a.severity - b.severity).slice(0, 5)
        return { status: item.options[1] ?? item.options[0], note: `${facts.wordfence.open_issues} Wordfence issue(s): ${worst.map((i) => `[${wfSeverityLabel(i.severity)}] ${i.message}`).join(' | ')}` }
      }
      case 'broken_images': {
        if (!crawl) return { status: null, note: 'No crawl yet' }
        const s = crawl.session
        if (s.imagesChecked === null || s.imagesChecked === undefined) return { status: null, note: 'This crawl did not look at the images, crawl again' }
        const list = s.brokenImages ?? []
        if (list.length === 0) return { status: item.options[0], note: `${s.imagesChecked} images looked at, all load` }
        const sample = list.slice(0, 5).map((b) => `${b.url} (${b.status ?? b.error ?? 'failed'})`).join(' | ')
        return { status: item.options[1] ?? item.options[0], note: `${list.length} of ${s.imagesChecked} images do not load: ${sample}` }
      }
      case 'ada_basic': {
        if (!website.url) return { status: null }
        const a = await scanWebsiteAccessibility(website.id, website.url, website.samplePaths ?? [])
        if (a.pages.length === 0) return { status: null, note: `The accessibility scan could not run${a.error ? ` (${a.error})` : ''}` }
        const total = (k: 'critical' | 'serious' | 'moderate' | 'minor') => a.pages.reduce((n, p) => n + p[k], 0)
        const rules = new Map<string, { help: string; nodes: number }>()
        for (const p of a.pages) for (const v of p.violations) if (v.impact === 'critical' || v.impact === 'serious') rules.set(v.id, { help: v.help, nodes: (rules.get(v.id)?.nodes ?? 0) + v.nodes })
        const top = [...rules.entries()].sort((x, y) => y[1].nodes - x[1].nodes).slice(0, 4).map(([id, r]) => `${r.help} (${r.nodes}, ${id})`)
        const seriousNow = total('critical') + total('serious')
        const trend = a.previousSeriousTotal !== null && a.previousAt ? ` ${seriousNow === a.previousSeriousTotal ? 'The same as' : seriousNow < a.previousSeriousTotal ? 'Better than' : 'Worse than'} on ${fmtDate(a.previousAt)} (${a.previousSeriousTotal} critical or serious on the homepage then).` : ''
        const note = `${a.pages.length} page(s) scanned: ${total('critical')} critical, ${total('serious')} serious, ${total('moderate')} moderate, ${total('minor')} minor.${top.length ? ` Most common serious issues: ${top.join('; ')}.` : ''}${trend} This is a basic automatic scan. It finds only part of the accessibility problems and is not a statement of legal compliance.`
        return seriousNow === 0 ? { status: item.options[0], note } : { status: item.options[1] ?? item.options[0], note }
      }
      case 'pagespeed': {
        if (!website.url) return { status: null }
        const ps = await measurePageSpeed(website.id, website.url)
        const m = ps.current.mobile
        const d = ps.current.desktop
        if (!m && !d) return { status: null, note: `PageSpeed could not be measured${ps.error ? ` (${ps.error})` : ''}` }
        const delta = (now?: { score: number }, was?: { score: number; measuredAt: Date }) =>
          now && was ? ` (${now.score - was.score >= 0 ? '+' : '-'}${Math.abs(now.score - was.score)} since ${fmtDate(new Date(was.measuredAt))})` : ''
        const parts: string[] = []
        if (m) parts.push(`Mobile ${m.score}${delta(m, ps.previous.mobile)}`)
        if (d) parts.push(`Desktop ${d.score}${delta(d, ps.previous.desktop)}`)
        const detail = m ?? d
        const extra = [detail?.lcpMs != null ? `LCP ${(detail.lcpMs / 1000).toFixed(1)} s` : null, detail?.clsMilli != null ? `CLS ${(detail.clsMilli / 1000).toFixed(2)}` : null, detail?.tbtMs != null ? `TBT ${detail.tbtMs} ms` : null].filter(Boolean)
        const note = `${parts.join(' · ')}${extra.length ? ` · ${extra.join(', ')} (${m ? 'mobile' : 'desktop'})` : ''}. The score varies a little from one measurement to the next.`
        // The target is judged on the mobile score (what Google ranks by); desktop is shown for information.
        const judged = (m ?? d)!.score
        return judged >= PAGESPEED_TARGET ? { status: item.options[0], note } : { status: item.options[1] ?? item.options[0], note: `${note} Below the target of ${PAGESPEED_TARGET}.` }
      }
      case 'email_auth': {
        if (!host) return { status: null }
        const e = await lookupEmailAuth(host)
        const problems: string[] = []
        if (!e.spf.found) problems.push('no SPF record')
        else if (e.spf.multiple) problems.push('more than one SPF record (mail servers may reject them all)')
        else if (e.spf.weak) problems.push('the SPF record allows anyone to send (+all or ?all)')
        if (!e.dmarc.found) problems.push('no DMARC record')
        const dmarc = e.dmarc.found ? `DMARC ok (policy ${e.dmarc.policy ?? 'unknown'}${e.dmarc.policy === 'none' ? ', monitoring only' : ''})` : 'DMARC missing'
        const dkim = e.dkim.found.length > 0 ? `DKIM found (${e.dkim.found.slice(0, 3).join(', ')})` : 'DKIM not found under the usual names, ask the mail provider'
        const summary = `${e.domain}: SPF ${e.spf.found ? 'ok' : 'missing'}, ${dmarc}, ${dkim}`
        return problems.length === 0 ? { status: item.options[0], note: summary } : { status: item.options[1] ?? item.options[0], note: `${summary}. To fix: ${problems.join('; ')}.` }
      }
      case 'admin_review': {
        if (!facts || !facts.last_seen_at || facts.administrators == null) return { status: null, note: 'This site is not reporting its administrators to WordPress Monitor' }
        const admins = facts.administrators
        const known2fa = admins.some((a) => a.two_factor !== null && a.two_factor !== undefined)
        const no2fa = admins.filter((a) => a.two_factor === false)
        const stale = admins.filter((a) => a.last_login && Date.now() - new Date(a.last_login).getTime() > 180 * 86400000)
        const who = (list: typeof admins) => list.map((a) => `${a.login}${a.email ? ` (${a.email})` : ''}`).join(', ')
        const issues: string[] = []
        if (no2fa.length > 0) issues.push(`No 2FA: ${who(no2fa)}`)
        if (stale.length > 0) issues.push(`No login for over 180 days: ${who(stale)}`)
        if (issues.length === 0 && !known2fa) return { status: null, note: `${admins.length} administrator(s). 2FA cannot be read on this site (it needs Wordfence Login Security or the Two Factor plugin), check it by hand.` }
        return issues.length === 0 ? { status: item.options[0], note: `${admins.length} administrator(s), all with 2FA` } : { status: item.options[1] ?? item.options[0], note: `${issues.join(' | ')}${known2fa ? '' : ' | 2FA cannot be read on this site'}` }
      }
      case 'update_log': {
        if (!facts || !facts.last_seen_at || facts.installed_plugins == null) return { status: null, note: 'The plugin on the site cannot list the installed plugins and their versions yet, update it' }
        if (!crawl) return { status: null, note: 'No crawl yet' }
        const [prev] = await db
          .select({ snap: crawlSessions.wpSnapshot, at: crawlSessions.wpSnapshotAt })
          .from(crawlSessions)
          .where(and(eq(crawlSessions.companyWebsiteId, website.id), isNotNull(crawlSessions.wpSnapshot), lt(crawlSessions.createdAt, crawl.session.createdAt as Date)))
          .orderBy(desc(crawlSessions.createdAt))
          .limit(1)
        const before = (prev?.snap as { facts?: Facts } | null | undefined)?.facts
        if (!before || before.installed_plugins == null || !before.installed_plugins.some((p) => p.version)) return { status: null, note: 'No earlier snapshot with versions to compare with yet. The log starts from the next crawl.' }
        const diff = (label: string, now: { slug: string; name: string; version: string | null }[], was: { slug: string; name: string; version: string | null }[]) => {
          const wasBySlug = new Map(was.map((x) => [x.slug, x]))
          const nowBySlug = new Map(now.map((x) => [x.slug, x]))
          const out: string[] = []
          for (const x of now) {
            const w = wasBySlug.get(x.slug)
            if (!w) out.push(`${x.name} ${x.version ?? ''} (new ${label})`.replace(/\s+/g, ' '))
            else if (w.version && x.version && w.version !== x.version) out.push(`${x.name} ${w.version} -> ${x.version}`)
          }
          for (const w of was) if (!nowBySlug.has(w.slug)) out.push(`${w.name} (removed ${label})`)
          return out
        }
        const changes = [
          ...(before.wp_version && facts.wp_version && before.wp_version !== facts.wp_version ? [`WordPress ${before.wp_version} -> ${facts.wp_version}`] : []),
          ...(before.php_version && facts.php_version && before.php_version !== facts.php_version ? [`PHP ${before.php_version} -> ${facts.php_version}`] : []),
          ...diff('plugin', facts.installed_plugins, before.installed_plugins),
          ...(facts.installed_themes && before.installed_themes ? diff('theme', facts.installed_themes, before.installed_themes) : []),
        ]
        const since = prev?.at ? fmtDate(new Date(prev.at)) : 'the previous crawl'
        return changes.length === 0
          ? { status: item.options[0], note: `No plugin, theme or WordPress change since ${since}` }
          : { status: item.options[0], note: `Since ${since}: ${changes.slice(0, 25).join('; ')}${changes.length > 25 ? `; and ${changes.length - 25} more` : ''}` }
      }
      case 'php_eol': {
        if (!facts || !facts.last_seen_at || !facts.php_version) return { status: null, note: 'This site is not reporting its PHP version to WordPress Monitor' }
        const s = phpSupport(facts.php_version)
        if (s.state === 'unknown') return { status: null, note: `PHP version "${facts.php_version}" could not be read` }
        if (s.state === 'supported') return { status: item.options[0], note: `PHP ${facts.php_version}${s.ends ? `, security fixes until ${fmtDate(new Date(`${s.ends}T00:00:00Z`))}` : ''}` }
        const when = s.ends ? fmtDate(new Date(`${s.ends}T00:00:00Z`)) : 'a while ago'
        return { status: item.options[1] ?? item.options[0], note: s.state === 'ended' ? `PHP ${facts.php_version} no longer gets security fixes (ended ${when}). Ask the host to move the site to a newer PHP.` : `PHP ${facts.php_version} stops getting security fixes on ${when} (${s.daysLeft} days). Plan the move to a newer PHP.` }
      }
      case 'domain_expiry': {
        if (!host) return { status: null }
        const d = await domainExpiry(host)
        if (!d.expires) return { status: null, note: `The expiry date of ${d.domain} could not be read (${d.error}). Check it with the registrar.` }
        const days = Math.ceil((d.expires.getTime() - Date.now()) / 86400000)
        const text = `${d.domain} expires on ${fmtDate(d.expires)}`
        return days > DOMAIN_WARN_DAYS ? { status: item.options[0], note: text } : { status: item.options[1] ?? item.options[0], note: days < 0 ? `${text}. It has already expired.` : `${text} (${days} days). Renew it soon.` }
      }
      case 'spam_comments': {
        if (!facts || !facts.last_seen_at || facts.comments_spam == null) return { status: null, note: 'This site is not reporting comments to WordPress Monitor' }
        return facts.comments_spam === 0 ? { status: item.options[0] } : { status: item.options[1] ?? item.options[0], note: `${facts.comments_spam} spam comment(s) to remove` }
      }
      case 'spam_forms': {
        if (!facts || !facts.last_seen_at) return { status: null, note: 'This site is not reporting to WordPress Monitor' }
        if (!facts.forms?.active || facts.forms.spam == null) return { status: 'N/A', note: 'Gravity Forms is not used on this site' }
        // Whether a submission is fake needs a person's eyes (the plugin does not send what people typed), so only the counts are given
        // and the status stays for the person. Nothing waiting at all is the one case that can be called Done.
        const waiting = facts.forms.total ?? 0
        if (waiting === 0 && facts.forms.spam === 0) return { status: item.options[0], note: 'No form entries waiting' }
        const parts = [`${waiting} entr${waiting === 1 ? 'y' : 'ies'} in Gravity Forms`, `${facts.forms.last_24h ?? 0} in the last 24 hours`, `${facts.forms.spam} in the spam folder`]
        return { status: NEED_CHECK, note: `Check for fake submissions: ${parts.join(', ')}` }
      }
      case 'uploads_code_exec': {
        if (!facts || !facts.last_seen_at || !facts.wordfence.active) return { status: null, note: 'Wordfence is not reporting for this site' }
        if (facts.wordfence.uploads_exec_disabled == null) return { status: null, note: 'The plugin on the site cannot read this Wordfence setting yet, update it' }
        return facts.wordfence.uploads_exec_disabled ? { status: item.options[0] } : { status: item.options[1] ?? item.options[0], note: 'Code execution in the Uploads directory is still allowed. Turn it off in Wordfence, All Options.' }
      }
      case 'file_manager': {
        if (!facts || !facts.last_seen_at || facts.installed_plugins == null) return { status: null, note: 'The plugin on the site cannot list the installed plugins yet, update it' }
        const found = facts.installed_plugins.filter((p) => /file[\s_-]?manager|filemanager/i.test(`${p.slug} ${p.name}`))
        return found.length === 0 ? { status: item.options[0] } : { status: item.options[1] ?? item.options[0], note: `Still installed: ${found.map((p) => `${p.name}${p.active ? ' (active)' : ''}`).join(', ')}` }
      }
      case 'gravatar_off': {
        if (!facts || !facts.last_seen_at || facts.avatars_enabled == null) return { status: null, note: 'The plugin on the site cannot read this setting yet, update it' }
        return facts.avatars_enabled ? { status: item.options[1] ?? item.options[0], note: 'Avatars (Gravatar) are still shown. Turn them off in Settings, Discussion.' } : { status: item.options[0] }
      }
      case 'dummy_user': {
        if (!facts || !facts.last_seen_at || facts.administrators == null) return { status: null, note: 'This site is not reporting its administrators to WordPress Monitor' }
        // A warning only: names that look like a leftover test account. A person decides whether it is one.
        const odd = facts.administrators.filter((a) => /^(admin|administrator|test|tester|demo|dummy|temp|user|root|support)\d*$/i.test(a.login) || /(dummy|test|demo|temp)/i.test(a.login) || /@(example|test|dummy|mailinator)\./i.test(a.email))
        return odd.length === 0 ? { status: item.options[0] } : { status: item.options[1] ?? item.options[0], note: `Check these administrators: ${odd.map((a) => `${a.login}${a.email ? ` (${a.email})` : ''}`).join(', ')}` }
      }
      case 'broken_links': {
        if (!crawl || !crawl.fresh) return { status: null, note: crawl ? `Last crawl is ${Math.floor(crawl.ageDays)} days old, crawl again` : 'No crawl yet' }
        const n = crawl.session.brokenPages ?? 0
        return n === 0 ? { status: item.options[0] } : { status: item.options[1] ?? item.options[0], note: `${n} broken page(s) in the latest crawl` }
      }
      case 'domain_www':
        return domainVariants(website.url, 'www')
      case 'domain_https':
        return domainVariants(website.url, 'https')
      case 'shot_home_desktop':
      case 'shot_home_mobile': {
        const device = item.source === 'shot_home_mobile' ? 'mobile' : 'desktop'
        const s = shots.find((x) => x.home && x.device === device)
        return s ? { status: NEED_CHECK, note: `Homepage: ${s.file}`, link: s.file } : { status: null, note: crawl?.fresh ? 'No homepage picture in the latest crawl' : 'Crawl with pictures needed' }
      }
      case 'shot_inner_desktop':
      case 'shot_inner_mobile': {
        const device = item.source === 'shot_inner_mobile' ? 'mobile' : 'desktop'
        const list = shots.filter((x) => !x.home && x.device === device)
        const seen = new Set<string>()
        const picked = list.filter((x) => (seen.has(x.url) ? false : (seen.add(x.url), true))).slice(0, SAMPLE_PAGES)
        if (picked.length === 0) return { status: null, note: crawl?.fresh ? 'No inner page pictures in the latest crawl' : 'Crawl with pictures needed' }
        return { status: NEED_CHECK, note: picked.map((p) => `${cleanPageTitle(p.title, p.url)}: ${p.file}`).join('\n'), link: picked[0].file }
      }
      default:
        return { status: null }
    }
  }

  const results = await Promise.all(todo.map(async (i) => [i, await fill(i).catch((e): Fill => ({ status: null, note: `Could not check this item: ${e instanceof Error ? e.message : 'unknown error'}` }))] as const))
  for (const [item, r] of results) {
    await db
      .update(maintenanceReportItems)
      .set({
        status: r.status,
        note: r.note ?? null,
        linkUrl: r.link ?? null,
        autoFilled: r.status !== null,
        developerId: r.status !== null ? report.developerId : null,
        checkedOn: r.status !== null ? today() : null,
      })
      .where(eq(maintenanceReportItems.id, item.id))
  }
}

// ---------- reading ----------

/** The report with its header facts (customer, website, WordPress and PHP versions) and its items. */
// ---------- what was updated, and the report before this one ----------

export type UpdateChange = { kind: 'core' | 'plugin' | 'theme'; name: string; from: string | null; to: string | null }
export type UpdateSummary = { changes: UpdateChange[]; checked_at: string | null }

type WpFacts = ReturnType<typeof evaluateWpSite>['facts']

/**
 * What changed on the site since the report's crawl: the crawl kept the WordPress data from before the updates, the latest report of the site is after them.
 * Null when the report has no crawl with WordPress data, or the site is not monitored.
 */
export async function computeUpdateSummary(report: { crawlSessionId: string | null; websiteId: string }): Promise<UpdateSummary | null> {
  if (!report.crawlSessionId) return null
  const [session] = await db.select({ snap: crawlSessions.wpSnapshot }).from(crawlSessions).where(eq(crawlSessions.id, report.crawlSessionId)).limit(1)
  const before = (session?.snap as { facts?: WpFacts } | null | undefined)?.facts ?? null
  const [website] = await db.select({ url: companyWebsites.url }).from(companyWebsites).where(eq(companyWebsites.id, report.websiteId)).limit(1)
  const wp = website ? await findWpSite(website.url) : undefined
  if (!before || !wp) return null
  const after = evaluateWpSite(wp.lastSeenAt, wp.lastReport as Record<string, unknown> | null).facts
  const changes: UpdateChange[] = []
  if (before.wp_version && after.wp_version && before.wp_version !== after.wp_version) changes.push({ kind: 'core', name: 'WordPress', from: before.wp_version, to: after.wp_version })
  const diff = (kind: 'plugin' | 'theme', a: WpFacts['installed_plugins'], b: WpFacts['installed_plugins']) => {
    if (!a || !b) return
    const was = new Map(a.map((x) => [x.slug, x]))
    for (const x of b) {
      const old = was.get(x.slug)
      if (!old) changes.push({ kind, name: x.name || x.slug, from: null, to: x.version })
      else if (old.version !== x.version) changes.push({ kind, name: x.name || x.slug, from: old.version, to: x.version })
    }
    const now = new Set(b.map((x) => x.slug))
    for (const x of a) if (!now.has(x.slug)) changes.push({ kind, name: x.name || x.slug, from: x.version, to: null })
  }
  diff('plugin', before.installed_plugins, after.installed_plugins)
  diff('theme', before.installed_themes, after.installed_themes)
  return { changes, checked_at: wp.lastSeenAt ? new Date(wp.lastSeenAt).toISOString() : null }
}

/** The status of each item (by label) in the previous report of the same website and template, to show next to this one. */
async function previousStatuses(report: { id: string; websiteId: string; templateKey: string; periodDate: string; createdAt: Date | string }) {
  const [prev] = await db
    .select({ id: maintenanceReports.id, periodDate: maintenanceReports.periodDate })
    .from(maintenanceReports)
    .where(
      and(
        eq(maintenanceReports.websiteId, report.websiteId),
        eq(maintenanceReports.templateKey, report.templateKey),
        sql`${maintenanceReports.id} <> ${report.id}`,
        sql`(${maintenanceReports.periodDate}, ${maintenanceReports.createdAt}) < (${report.periodDate}::date, ${new Date(report.createdAt).toISOString()}::timestamptz)`
      )
    )
    .orderBy(desc(maintenanceReports.periodDate), desc(maintenanceReports.createdAt))
    .limit(1)
  if (!prev) return null
  const rows = await db.select({ label: maintenanceReportItems.label, status: maintenanceReportItems.status }).from(maintenanceReportItems).where(eq(maintenanceReportItems.reportId, prev.id))
  const statuses: Record<string, string> = {}
  for (const r of rows) if (r.status) statuses[r.label.trim().toLowerCase()] = r.status
  return { id: prev.id, period_date: prev.periodDate, statuses }
}

export async function loadMaintenanceReport(reportId: string) {
  const [report] = await db.select().from(maintenanceReports).where(eq(maintenanceReports.id, reportId)).limit(1)
  if (!report) return null
  const [website] = await db.select().from(companyWebsites).where(eq(companyWebsites.id, report.websiteId)).limit(1)
  const [company] = await db.select({ id: companies.id, name: companies.name }).from(companies).where(eq(companies.id, report.companyId)).limit(1)
  const [tpl] = await db.select().from(maintenanceTemplates).where(eq(maintenanceTemplates.key, report.templateKey)).limit(1)
  const branding = resolveBranding(tpl ?? { name: report.templateName })
  const [dev] = report.developerId ? await db.select({ first: users.firstName, last: users.lastName, email: users.email }).from(users).where(eq(users.id, report.developerId)).limit(1) : []
  const wp = website ? await findWpSite(website.url) : undefined
  const items = await db.select().from(maintenanceReportItems).where(eq(maintenanceReportItems.reportId, reportId)).orderBy(maintenanceReportItems.pos)
  const [bound] = report.crawlSessionId ? await db.select({ snap: crawlSessions.wpSnapshot, snapAt: crawlSessions.wpSnapshotAt }).from(crawlSessions).where(eq(crawlSessions.id, report.crawlSessionId)).limit(1) : []
  const snapFacts = (bound?.snap as { facts?: { wp_version?: string | null; php_version?: string | null } } | null | undefined)?.facts ?? null
  const crawlRows = await db
    .select({ id: crawlSessions.id, createdAt: crawlSessions.createdAt, totalPages: crawlSessions.totalPages, brokenPages: crawlSessions.brokenPages })
    .from(crawlSessions)
    .where(and(eq(crawlSessions.companyWebsiteId, report.websiteId), eq(crawlSessions.status, 'completed')))
    .orderBy(desc(crawlSessions.createdAt))
  const crawls = crawlRows.map((c) => ({ id: c.id, created_at: c.createdAt ? new Date(c.createdAt).toISOString() : '', total_pages: c.totalPages ?? 0, broken_pages: c.brokenPages ?? 0 }))
  // Is the site's data newer than what was kept with the crawl? Then the report may be missing updates that came after the crawl.
  const liveAt = wp?.lastSeenAt ? new Date(wp.lastSeenAt) : null
  const snapAt = bound?.snapAt ? new Date(bound.snapAt) : null
  const wpFreshness = wp
    ? { site_id: wp.id, snapshot_at: snapAt ? snapAt.toISOString() : null, live_at: liveAt ? liveAt.toISOString() : null, newer: !!report.crawlSessionId && (!snapAt || (liveAt !== null && liveAt.getTime() - snapAt.getTime() > 30 * 60000)) }
    : null
  return {
    report,
    crawls,
    wp: wpFreshness,
    comparison: await loadComparison(report.crawlSessionId),
    // A final report keeps what was updated then; a draft shows it as of now.
    updates: report.status === 'final' && report.updateSummary ? (report.updateSummary as UpdateSummary) : await computeUpdateSummary(report),
    previous: await previousStatuses(report),
    branding,
    header: {
      company_name: company?.name ?? '',
      website_url: website?.url ?? '',
      website_title: website?.title ?? '',
      wp_version: snapFacts?.wp_version ?? wp?.wpVersion ?? null,
      php_version: snapFacts?.php_version ?? wp?.phpVersion ?? null,
      developer: dev ? [dev.first, dev.last].filter(Boolean).join(' ') || dev.email : null,
    },
    items,
  }
}

/** The public addresses of a report that is final and shared (null otherwise): the whole report, and only the before and after pictures. */
export function shareUrls(token: string | null, status: string, request: Request, hasAfter = true) {
  if (!token || status !== 'final') return { share_url: null, before_after_url: null }
  const base = (process.env.AUTH_URL ?? process.env.NEXTAUTH_URL ?? '').trim().replace(/\/+$/, '') || new URL(request.url).origin
  return { share_url: `${base}/report/${token}`, before_after_url: hasAfter ? `${base}/report/${token}/before-after` : null }
}

export const newShareToken = () => randomBytes(24).toString('base64url')

// ---------- the public page (hash address) ----------

/** The report behind a share hash. Only a final report that is being shared is returned. */
export async function loadSharedMaintenanceReport(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null
  const [row] = await db.select({ id: maintenanceReports.id, status: maintenanceReports.status }).from(maintenanceReports).where(eq(maintenanceReports.shareToken, token)).limit(1)
  if (!row || row.status !== 'final') return null
  return loadMaintenanceReport(row.id)
}

/** Notes the system wrote from plugin and security scans stay inside the team: they name plugins and weaknesses. */
const PRIVATE_NOTE_SOURCES = new Set(['plugin_updates', 'malware', 'uploads_code_exec', 'file_manager', 'dummy_user', 'admin_review'])
export const isPrivateNote = (item: { source: string | null; autoFilled: boolean; edited: boolean }) => !!item.source && PRIVATE_NOTE_SOURCES.has(item.source) && item.autoFilled && !item.edited

// ---------- before and after the update ----------

export type ComparisonPair = { url: string; title: string; home: boolean; device: 'desktop' | 'mobile'; before: string; after: string | null; after_at: string | null }

const AFTER_MAX_PAGES = 4

/**
 * The pictures to compare: the "before" ones come only from the report's crawl (the pages it photographed, homepage first, at most four pages),
 * the "after" ones from the after-update captures, null while not taken. Empty when the crawl took no pictures.
 */
export async function loadComparison(crawlSessionId: string | null): Promise<ComparisonPair[]> {
  if (!crawlSessionId) return []
  const before = await crawlShots(crawlSessionId)
  if (before.length === 0) return []
  const afterRows = await db.select().from(screenshots).where(sql`${screenshots.tags} @> ARRAY[${`after-crawl:${crawlSessionId}`}]::text[]`).orderBy(desc(screenshots.createdAt))
  const after = new Map<string, { file: string; at: string | null }>()
  for (const r of afterRows) {
    const url = (r.tags ?? []).find((t) => t.startsWith('src:'))?.slice(4) ?? r.description ?? ''
    const device = (r.tags ?? []).includes('device:mobile') ? 'mobile' : 'desktop'
    if (!after.has(`${url}|${device}`)) after.set(`${url}|${device}`, { file: r.fileUrl, at: r.createdAt ? new Date(r.createdAt).toISOString() : null })
  }
  const pages = new Set([...before].sort((x, y) => Number(y.home) - Number(x.home)).map((b) => b.url))
  const keep = new Set([...pages].slice(0, AFTER_MAX_PAGES))
  const out: ComparisonPair[] = []
  const seen = new Set<string>()
  for (const b of before) {
    const key = `${b.url}|${b.device}`
    if (!keep.has(b.url) || seen.has(key)) continue
    seen.add(key)
    out.push({ url: b.url, title: b.home ? 'Homepage' : cleanPageTitle(b.title, b.url), home: b.home, device: b.device, before: b.file, after: after.get(key)?.file ?? null, after_at: after.get(key)?.at ?? null })
  }
  return out.sort((x, y) => Number(y.home) - Number(x.home) || x.title.localeCompare(y.title) || x.device.localeCompare(y.device))
}


/**
 * Photographs again, now that the updates are done, the pages the report's crawl photographed (the homepage first, at most four pages, desktop and mobile).
 * The earlier "after" pictures of this crawl are removed first, so it can be repeated. A picture that fails is skipped.
 */
export async function captureAfterUpdate(reportId: string, userId: string): Promise<{ taken: number; failed: number; error?: string }> {
  const [report] = await db.select().from(maintenanceReports).where(eq(maintenanceReports.id, reportId)).limit(1)
  if (!report?.crawlSessionId) return { taken: 0, failed: 0, error: 'This report is not tied to a crawl' }
  const crawlId = report.crawlSessionId
  const before = await crawlShots(crawlId)
  const urls = [...new Map(before.sort((a, b) => Number(b.home) - Number(a.home)).map((b) => [b.url, b.url])).values()].slice(0, AFTER_MAX_PAGES)
  if (urls.length === 0) return { taken: 0, failed: 0, error: 'The crawl of this report has no pictures to compare with' }

  const old = await db.select({ id: screenshots.id }).from(screenshots).where(sql`${screenshots.tags} @> ARRAY[${`after-crawl:${crawlId}`}]::text[]`)
  for (const o of old) await deleteWebCapture(o.id).catch(() => undefined)

  let taken = 0
  let failed = 0
  for (const url of urls) {
    for (const device of ['desktop', 'mobile'] as const) {
      try {
        await captureAndSave({ userId, url, device, fullPage: true, crawlSessionId: crawlId, phase: 'after' })
        taken++
      } catch (e) {
        failed++
        console.error(`[Maintenance] after-update picture of ${url} (${device}) failed:`, e instanceof Error ? e.message : e)
      }
    }
  }
  return { taken, failed }
}
