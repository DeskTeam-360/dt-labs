import { and, eq, isNull, lte, or, type SQL } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { apiUnauthorized, getApiUser, isTeamRole } from '@/lib/api-auth'
import { caseStudies } from '@/lib/db'
import { sanitizeRichHtml } from '@/lib/sanitize-rich-html'
import { isValidYmd, wibTodayYmd } from '@/lib/user-capacity'

/** Who may write and manage case studies, and see who read them. Every other staff member reads the published ones. */
export const CASE_STUDY_WRITERS = ['admin', 'operations', 'manager'] as const
export const CASE_STUDY_STATUSES = ['draft', 'published', 'trash'] as const
export type CaseStudyStatus = (typeof CASE_STUDY_STATUSES)[number]

export const isCaseStudyWriter = (role: string) => (CASE_STUDY_WRITERS as readonly string[]).includes(role)

/** The caller (session or API key with `case-studies:write`) when they are staff; otherwise the answer to send back. */
export async function caseStudyCaller(request: Request) {
  const me = await getApiUser(request, 'case-studies:write')
  if (!me) return { error: apiUnauthorized(request) }
  if (!isTeamRole(me.role)) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { me, writer: isCaseStudyWriter(me.role) }
}

/** Tags as people type them: a list, or one text split on commas and semicolons. Trimmed, no duplicates (case ignored), at most 20. */
export function parseTags(input: unknown): string[] {
  const raw = Array.isArray(input) ? input.map(String) : typeof input === 'string' ? input.split(/[,;]/) : []
  const seen = new Set<string>()
  const out: string[] = []
  for (const t of raw) {
    const v = t.replace(/\s+/g, ' ').trim().slice(0, 40)
    if (!v || seen.has(v.toLowerCase())) continue
    seen.add(v.toLowerCase())
    out.push(v)
    if (out.length >= 20) break
  }
  return out
}

export type CaseStudyInput = {
  title?: string
  content?: string
  tags?: string[]
  incidentFrom?: string | null
  incidentTo?: string | null
  releaseDate?: string | null
  status?: CaseStudyStatus
  thumbnailUrl?: string | null
  createdVia?: string | null
}

const dateOrNull = (v: unknown): string | null | { error: string } => {
  if (v === null || v === '' || v === undefined) return null
  return isValidYmd(v) ? (v as string) : { error: 'Dates must be YYYY-MM-DD' }
}

/** Reads the fields that were sent (partial for an update; a new one needs a title). */
export function readCaseStudyInput(b: Record<string, unknown>, isNew: boolean): { error: string } | { data: CaseStudyInput } {
  const data: CaseStudyInput = {}
  if (b.title !== undefined || isNew) {
    const title = String(b.title ?? '').trim().slice(0, 300)
    if (!title) return { error: 'Give the case study a title' }
    data.title = title
  }
  if (b.content !== undefined) data.content = sanitizeRichHtml(String(b.content).slice(0, 500_000))
  if (b.tags !== undefined) data.tags = parseTags(b.tags)
  for (const [key, field] of [['incident_from', 'incidentFrom'], ['incident_to', 'incidentTo'], ['release_date', 'releaseDate']] as const) {
    if (b[key] === undefined) continue
    const d = dateOrNull(b[key])
    if (d !== null && typeof d === 'object') return d
    data[field] = d
  }
  if (b.status !== undefined) {
    if (!(CASE_STUDY_STATUSES as readonly string[]).includes(String(b.status))) return { error: 'status must be draft, published or trash' }
    data.status = b.status as CaseStudyStatus
  }
  if (b.thumbnail_url !== undefined) {
    const u = b.thumbnail_url === null ? '' : String(b.thumbnail_url).trim()
    if (u && !/^https?:\/\//i.test(u)) return { error: 'thumbnail_url must be an http(s) address' }
    data.thumbnailUrl = u || null
  }
  if (typeof b.via === 'string') data.createdVia = b.via.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 60) || null
  const from = data.incidentFrom
  const to = data.incidentTo
  if (from && to && to < from) return { error: 'The event ends before it starts' }
  return { data }
}

/** What a non-writer may open: published, and already released. */
export function visibleToReaders(): SQL {
  return and(eq(caseStudies.status, 'published'), or(isNull(caseStudies.releaseDate), lte(caseStudies.releaseDate, wibTodayYmd())))!
}

export const plainExcerpt = (html: string, n = 220) => {
  const t = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n).trimEnd()}…` : t
}
