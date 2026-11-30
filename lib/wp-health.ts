/** How a monitored WordPress site is doing, worked out from its latest report. Used by the company Websites tab (and meant for the dashboard and alarms). */

export type WpHealthLevel = 'red' | 'yellow' | 'green'
export type WpProblem = { code: string; level: 'red' | 'yellow' | 'info'; text: string }

export type WpUpdateItem = { name: string; version: string | null; new_version: string | null }

const updateList = (v: unknown): WpUpdateItem[] =>
  Array.isArray(v)
    ? v.map((u) => ({
        name: String(u?.name ?? u?.slug ?? 'Unknown').slice(0, 100),
        version: typeof u?.version === 'string' ? u.version : null,
        new_version: typeof u?.new_version === 'string' ? u.new_version : null,
      }))
    : []

export type WpFacts = {
  wp_version: string | null
  php_version: string | null
  core_update_available: boolean
  core_latest: string | null
  plugin_updates: number
  theme_updates: number
  ssl: { https: boolean; days_left: number | null; expired: boolean; valid_to: string | null; error: string | null }
  backup: { installed: boolean; last_time: string | null; last_success: boolean | null }
  failed_logins_24h: number | null
  wordfence: { active: boolean; open_issues: number | null; version: string | null; uploads_exec_disabled: boolean | null; status_counts: Record<string, number> | null; pending_issues: number | null; issues_debug: { table: string | null; prefix: string | null; candidates: Record<string, number> } | null; tables: string[] | null; issues: { type: string; severity: number; message: string }[] }
  plugin_update_list: WpUpdateItem[]
  theme_update_list: WpUpdateItem[]
  /** Comments waiting in the spam folder and Gravity Forms spam entries; null = the plugin did not say. */
  comments_spam: number | null
  forms: { active: boolean; spam: number | null; total: number | null; last_24h: number | null }
  /** Shown avatars (Gravatar) and the installed plugins; null = the plugin on the site is too old to say. */
  avatars_enabled: boolean | null
  installed_plugins: { slug: string; name: string; version: string | null; active: boolean }[] | null
  installed_themes: { slug: string; name: string; version: string | null; active: boolean }[] | null
  /** two_factor null = the site cannot tell (no Wordfence Login Security or Two Factor plugin); last_login null = not known. */
  administrators: { login: string; email: string; registered: string | null; two_factor: boolean | null; last_login: string | null }[] | null
  /** The version of the DeskTeam360 Monitor plugin on the site; null = a version that does not say (before 0.3.2). */
  plugin_version: string | null
  last_seen_at: string | null
}

/** Wordfence's own scale: 1 critical, 2 high, 3 medium, 4 low. */
export const WF_SEVERITY_ORDER = ['Critical', 'High', 'Medium', 'Low'] as const
export const wfSeverityLabel = (severity: number): (typeof WF_SEVERITY_ORDER)[number] => (severity <= 1 ? 'Critical' : severity === 2 ? 'High' : severity === 3 ? 'Medium' : 'Low')
export const wfSeverityCounts = (issues: { severity: number }[]): Partial<Record<(typeof WF_SEVERITY_ORDER)[number], number>> => {
  const out: Partial<Record<(typeof WF_SEVERITY_ORDER)[number], number>> = {}
  for (const i of issues) out[wfSeverityLabel(i.severity)] = (out[wfSeverityLabel(i.severity)] ?? 0) + 1
  return out
}

const HOUR_MS = 3600000
const DAY_MS = 86400000
const NO_REPORT_HOURS = 3
const BACKUP_MAX_DAYS = 30
const SSL_WARN_DAYS = 14
const PLUGIN_UPDATES_WARN = 5
const FAILED_LOGINS_WARN = 50
const MIN_PHP = 8.1

type Report = Record<string, any> | null | undefined

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const phpMajorMinor = (v: string | null) => {
  const m = /^(\d+)\.(\d+)/.exec(v ?? '')
  return m ? Number(`${m[1]}.${m[2]}`) : null
}
const ago = (ms: number) => (ms >= DAY_MS ? `${Math.floor(ms / DAY_MS)} days` : `${Math.max(1, Math.floor(ms / HOUR_MS))} hours`)

/** The facts worth showing and the problems found (red = act now, yellow = look at it, info = for your knowledge). */
export function evaluateWpSite(lastSeenAt: Date | string | null | undefined, report: Report, now: Date = new Date()): { level: WpHealthLevel; problems: WpProblem[]; facts: WpFacts } {
  const r = report ?? {}
  const seen = lastSeenAt ? new Date(lastSeenAt) : null
  const problems: WpProblem[] = []

  const updates = r.updates ?? {}
  const ssl = r.ssl ?? {}
  const backup = r.backup ?? {}
  const wf = r.wordfence ?? {}
  const users = r.users ?? {}
  const facts: WpFacts = {
    wp_version: typeof r.wp_version === 'string' ? r.wp_version : null,
    php_version: typeof r.php_version === 'string' ? r.php_version : null,
    core_update_available: updates.core_update_available === true,
    core_latest: typeof updates.core_latest === 'string' ? updates.core_latest : null,
    plugin_updates: Array.isArray(updates.plugins) ? updates.plugins.length : 0,
    theme_updates: Array.isArray(updates.themes) ? updates.themes.length : 0,
    ssl: {
      https: ssl.https === true,
      days_left: num(ssl.days_left),
      expired: ssl.expired === true,
      valid_to: typeof ssl.valid_to === 'string' ? ssl.valid_to : null,
      error: typeof ssl.error === 'string' ? ssl.error : null,
    },
    backup: {
      installed: backup.updraftplus === true,
      last_time: typeof backup.last_time === 'string' ? backup.last_time : null,
      last_success: typeof backup.last_success === 'boolean' ? backup.last_success : null,
    },
    failed_logins_24h: num(users.failed_logins_24h),
    wordfence: {
      active: wf.active === true,
      open_issues: num(wf.open_issues),
      version: typeof wf.version === 'string' ? wf.version : null,
      uploads_exec_disabled: typeof wf.code_exec_uploads_disabled === 'boolean' ? wf.code_exec_uploads_disabled : null,
      status_counts: wf.status_counts && typeof wf.status_counts === 'object' && !Array.isArray(wf.status_counts) ? Object.fromEntries(Object.entries(wf.status_counts).map(([k, v]) => [String(k).slice(0, 30), Number(v) || 0])) : null,
      pending_issues: num(wf.pending_issues),
      issues_debug: wf.issues_debug && typeof wf.issues_debug === 'object' && !Array.isArray(wf.issues_debug)
        ? {
            table: typeof wf.issues_debug.table === 'string' ? wf.issues_debug.table.slice(0, 80) : null,
            prefix: typeof wf.issues_debug.prefix === 'string' ? wf.issues_debug.prefix.slice(0, 40) : null,
            candidates: wf.issues_debug.candidates && typeof wf.issues_debug.candidates === 'object' && !Array.isArray(wf.issues_debug.candidates)
              ? Object.fromEntries(Object.entries(wf.issues_debug.candidates).slice(0, 10).map(([k, v]) => [String(k).slice(0, 80), Number(v) || 0]))
              : {},
          }
        : null,
      tables: Array.isArray(wf.tables) ? wf.tables.map((t: unknown) => String(t)).slice(0, 40) : null,
      issues: Array.isArray(wf.issues)
        ? wf.issues.map((i: any) => ({ type: String(i?.type ?? ''), severity: Number(i?.severity ?? 0), message: String(i?.message ?? '').slice(0, 300) }))
        : [],
    },
    plugin_update_list: updateList(updates.plugins),
    theme_update_list: updateList(updates.themes),
    comments_spam: num(r.comments?.spam),
    forms: {
      active: r.gravityforms?.active !== false && Array.isArray(r.gravityforms?.forms),
      spam: Array.isArray(r.gravityforms?.forms) ? r.gravityforms.forms.reduce((n: number, f: any) => n + (Number(f?.spam) || 0), 0) : null,
      total: Array.isArray(r.gravityforms?.forms) ? r.gravityforms.forms.reduce((n: number, f: any) => n + (Number(f?.total) || 0), 0) : null,
      last_24h: Array.isArray(r.gravityforms?.forms) ? r.gravityforms.forms.reduce((n: number, f: any) => n + (Number(f?.last_24h) || 0), 0) : null,
    },
    avatars_enabled: typeof r.site?.avatars_enabled === 'boolean' ? r.site.avatars_enabled : null,
    installed_plugins: Array.isArray(r.site?.installed_plugins)
      ? r.site.installed_plugins.map((p: any) => ({ slug: String(p?.slug ?? '').slice(0, 100), name: String(p?.name ?? '').slice(0, 100), version: typeof p?.version === 'string' ? p.version.slice(0, 40) : null, active: p?.active === true }))
      : null,
    installed_themes: Array.isArray(r.site?.installed_themes)
      ? r.site.installed_themes.map((t: any) => ({ slug: String(t?.slug ?? '').slice(0, 100), name: String(t?.name ?? '').slice(0, 100), version: typeof t?.version === 'string' ? t.version.slice(0, 40) : null, active: t?.active === true }))
      : null,
    administrators: Array.isArray(users.administrators)
      ? users.administrators.map((a: any) => ({
          login: String(a?.login ?? '').slice(0, 100),
          email: String(a?.email ?? '').slice(0, 150),
          registered: typeof a?.registered === 'string' ? a.registered : null,
          two_factor: typeof a?.two_factor === 'boolean' ? a.two_factor : null,
          last_login: typeof a?.last_login === 'string' ? a.last_login : null,
        }))
      : null,
    plugin_version: typeof r.plugin_version === 'string' ? r.plugin_version.slice(0, 20) : null,
    last_seen_at: seen ? seen.toISOString() : null,
  }

  if (!seen) problems.push({ code: 'no_report', level: 'yellow', text: 'No report received yet' })
  else if (now.getTime() - seen.getTime() > NO_REPORT_HOURS * HOUR_MS) problems.push({ code: 'no_report', level: 'red', text: `No report for ${ago(now.getTime() - seen.getTime())}` })

  if (seen) {
    if (facts.ssl.expired) problems.push({ code: 'ssl', level: 'red', text: 'SSL certificate expired' })
    else if (facts.ssl.days_left !== null && facts.ssl.days_left <= SSL_WARN_DAYS) problems.push({ code: 'ssl', level: 'yellow', text: `SSL certificate expires in ${facts.ssl.days_left} days` })

    if (facts.backup.installed) {
      const last = facts.backup.last_time ? new Date(facts.backup.last_time) : null
      // Real backups live in IDrive, so UpdraftPlus is for information only and never raises an alarm.
      if (facts.backup.last_success === false) problems.push({ code: 'backup', level: 'info', text: 'The last UpdraftPlus backup failed' })
      else if (!last) problems.push({ code: 'backup', level: 'info', text: 'No UpdraftPlus backup has been made yet' })
      else if (now.getTime() - last.getTime() > BACKUP_MAX_DAYS * DAY_MS) problems.push({ code: 'backup', level: 'info', text: `Last UpdraftPlus backup is ${ago(now.getTime() - last.getTime())} old` })
    } else {
      problems.push({ code: 'no_updraft', level: 'info', text: 'UpdraftPlus is not installed (no backup information)' })
    }

    const php = phpMajorMinor(facts.php_version)
    if (php !== null && php < MIN_PHP) problems.push({ code: 'php_old', level: 'yellow', text: `PHP ${facts.php_version} is below ${MIN_PHP}` })
    if (facts.core_update_available) problems.push({ code: 'core_update', level: 'yellow', text: `WordPress update available${facts.core_latest ? ` (${facts.core_latest})` : ''}` })
    if (facts.plugin_updates >= PLUGIN_UPDATES_WARN) problems.push({ code: 'plugin_updates', level: 'yellow', text: `${facts.plugin_updates} plugin updates pending` })
    if (facts.failed_logins_24h !== null && facts.failed_logins_24h > FAILED_LOGINS_WARN) problems.push({ code: 'failed_logins', level: 'yellow', text: `${facts.failed_logins_24h} failed logins in 24 hours` })
    if (facts.wordfence.open_issues !== null && facts.wordfence.open_issues > 0) {
      // Critical and high issues turn the alarm red; only medium and low ones keep it yellow.
      const bySeverity = wfSeverityCounts(facts.wordfence.issues)
      const serious = (bySeverity.Critical ?? 0) + (bySeverity.High ?? 0)
      const listed = Object.values(bySeverity).reduce((n, v) => n + v, 0)
      const parts = WF_SEVERITY_ORDER.filter((k) => bySeverity[k]).map((k) => `${bySeverity[k]} ${k.toLowerCase()}`)
      const rest = facts.wordfence.open_issues - listed
      if (rest > 0) parts.push(`${rest} more`)
      const total = `${facts.wordfence.open_issues} open Wordfence issue${facts.wordfence.open_issues === 1 ? '' : 's'}`
      problems.push({ code: 'wordfence', level: serious > 0 ? 'red' : 'yellow', text: parts.length > 0 ? `${total} (${parts.join(', ')})` : total })
    }
  }

  const level: WpHealthLevel = problems.some((p) => p.level === 'red') ? 'red' : problems.some((p) => p.level === 'yellow') ? 'yellow' : 'green'
  return { level, problems, facts }
}
