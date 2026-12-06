import { and, desc, eq, isNull } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { apiUnauthorized, getApiUser, isTeamRole } from '@/lib/api-auth'
import { ticketVisibility } from '@/lib/api-v1'
import { db, tickets,ticketTimeTracker } from '@/lib/db'
import { assertValidJobTypeSlugOrNull, loadActiveJobTypeTitleMap } from '@/lib/job-types-db'

const MAX_NOTE = 2000
const MAX_DURATION = 2147483647

const cleanVia = (v: unknown) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').trim() : '')
const badVia = () => NextResponse.json({ error: 'via is required: the name of the AI assistant doing this, for example "Claude" or "ChatGPT" (2 to 60 characters)' }, { status: 400 })

function shape(row: typeof ticketTimeTracker.$inferSelect, titles: Map<string, string>) {
  const started = new Date(row.startTime)
  return {
    session_id: row.id,
    ticket_id: row.ticketId,
    job_type: row.jobType ?? null,
    job_type_title: row.jobType ? (titles.get(row.jobType) ?? null) : null,
    started_at: started.toISOString(),
    stopped_at: row.stopTime ? new Date(row.stopTime).toISOString() : null,
    duration_seconds: row.stopTime ? (row.durationSeconds ?? 0) : Math.max(0, Math.floor((Date.now() - started.getTime()) / 1000)),
    note: row.note ?? null,
  }
}

function parseTicketId(raw: string): number | null {
  const n = Number(raw.replace(/^#/, ''))
  return Number.isInteger(n) && n > 0 ? n : null
}

/** The calling person (key owner) when the key has the time scope and the owner is staff; otherwise the answer to send back. */
async function caller(request: Request) {
  const me = await getApiUser(request, 'time:write')
  if (!me) return { error: apiUnauthorized(request) }
  if (!isTeamRole(me.role)) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { me }
}

/**
 * POST /api/v1/tickets/{id}/timer/start { job_type?, via } - starts the time tracker on a ticket for the key's owner, like the Start button.
 * Timers on different tickets can run at the same time (as in the app); if this ticket already has a running timer of the owner, that one is returned.
 */
export async function startApiTimer(request: Request, rawId: string) {
  const c = await caller(request)
  if (c.error) return c.error
  const me = c.me
  const ticketId = parseTicketId(rawId)
  if (!ticketId) return NextResponse.json({ error: 'Invalid ticket number' }, { status: 400 })

  const body = (await request.json().catch(() => ({}))) as { job_type?: unknown; via?: unknown }
  const via = cleanVia(body.via)
  if (via.length < 2 || via.length > 60) return badVia()

  const visible = await ticketVisibility(me)
  const [t] = await db
    .select({ id: tickets.id })
    .from(tickets)
    .where(visible ? and(eq(tickets.id, ticketId), eq(tickets.ticketType, 'support'), visible) : and(eq(tickets.id, ticketId), eq(tickets.ticketType, 'support')))
    .limit(1)
  if (!t) return NextResponse.json({ error: 'Ticket not found' }, { status: 404 })

  let jobType: string | null = null
  if (body.job_type !== undefined && body.job_type !== null && body.job_type !== '') {
    if (typeof body.job_type !== 'string') return NextResponse.json({ error: 'job_type must be a job type slug (see get_active_timers)' }, { status: 400 })
    jobType = body.job_type.trim().slice(0, 64)
    try {
      await assertValidJobTypeSlugOrNull(jobType)
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 400 })
    }
  }

  const titles = await loadActiveJobTypeTitleMap()
  const [running] = await db
    .select()
    .from(ticketTimeTracker)
    .where(and(eq(ticketTimeTracker.ticketId, ticketId), eq(ticketTimeTracker.userId, me.id), eq(ticketTimeTracker.trackerType, 'timer'), isNull(ticketTimeTracker.stopTime)))
    .orderBy(desc(ticketTimeTracker.startTime))
    .limit(1)
  if (running) return NextResponse.json({ ...shape(running, titles), already_running: true, via })

  const [row] = await db
    .insert(ticketTimeTracker)
    .values({ ticketId, userId: me.id, trackerType: 'timer', startTime: new Date(), ...(jobType ? { jobType } : {}) })
    .returning()
  return NextResponse.json({ ...shape(row, titles), already_running: false, via }, { status: 201 })
}

/**
 * POST /api/v1/tickets/{id}/timer/stop { note, session_id?, via } - stops a running timer of the key's owner. Every finished session needs a
 * work note (the app asks for it too). Without session_id the owner's running timer on this ticket is stopped; with more than one, session_id is required.
 */
export async function stopApiTimer(request: Request, rawId: string) {
  const c = await caller(request)
  if (c.error) return c.error
  const me = c.me
  const ticketId = parseTicketId(rawId)
  if (!ticketId) return NextResponse.json({ error: 'Invalid ticket number' }, { status: 400 })

  const body = (await request.json().catch(() => ({}))) as { note?: unknown; session_id?: unknown; via?: unknown }
  const via = cleanVia(body.via)
  if (via.length < 2 || via.length > 60) return badVia()
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, MAX_NOTE) : ''
  if (!note) return NextResponse.json({ error: 'note is required: what was worked on in this session (plain text, up to 2000 characters)' }, { status: 400 })

  const running = await db
    .select()
    .from(ticketTimeTracker)
    .where(and(eq(ticketTimeTracker.ticketId, ticketId), eq(ticketTimeTracker.userId, me.id), eq(ticketTimeTracker.trackerType, 'timer'), isNull(ticketTimeTracker.stopTime)))
    .orderBy(desc(ticketTimeTracker.startTime))
  let target = running[0]
  if (typeof body.session_id === 'string' && body.session_id.trim()) {
    target = running.find((r) => r.id === body.session_id) as typeof target
  } else if (running.length > 1) {
    return NextResponse.json({ error: 'More than one timer is running on this ticket: send session_id (see get_active_timers)', sessions: running.map((r) => r.id) }, { status: 400 })
  }
  if (!target) return NextResponse.json({ error: 'No running timer of yours was found on this ticket' }, { status: 404 })

  const stopTime = new Date()
  const duration = Math.min(MAX_DURATION, Math.max(0, Math.floor((stopTime.getTime() - new Date(target.startTime).getTime()) / 1000)))
  const [row] = await db
    .update(ticketTimeTracker)
    .set({ stopTime, durationSeconds: duration, durationAdjustment: duration, note })
    .where(and(eq(ticketTimeTracker.id, target.id), isNull(ticketTimeTracker.stopTime)))
    .returning()
  if (!row) return NextResponse.json({ error: 'The timer was already stopped' }, { status: 409 })
  return NextResponse.json({ ...shape(row, await loadActiveJobTypeTitleMap()), via })
}

/** GET /api/v1/timer/active - the key owner's running timers on all tickets, and the job types a timer can be started with. */
export async function activeApiTimers(request: Request) {
  const c = await caller(request)
  if (c.error) return c.error
  const titles = await loadActiveJobTypeTitleMap()
  const rows = await db
    .select()
    .from(ticketTimeTracker)
    .where(and(eq(ticketTimeTracker.userId, c.me.id), eq(ticketTimeTracker.trackerType, 'timer'), isNull(ticketTimeTracker.stopTime)))
    .orderBy(desc(ticketTimeTracker.startTime))
  return NextResponse.json({
    active: rows.map((r) => shape(r, titles)),
    job_types: [...titles.entries()].map(([slug, title]) => ({ slug, title })),
  })
}
