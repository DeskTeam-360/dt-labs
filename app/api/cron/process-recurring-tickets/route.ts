/**
 * POST /api/cron/process-recurring-tickets
 * Called every minute by the server cron job.
 * Finds all active recurring rules whose nextRunAt <= now, creates the ticket,
 * logs the run, and schedules the next run.
 */
import { and, eq, isNotNull, lte } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'

import { runDueCrawlSchedules } from '@/lib/crawl-schedule-runner'
import { db, recurringTickets } from '@/lib/db'
import { runRecurringRule } from '@/lib/recurring-ticket-run'

function cronAuth(req: NextRequest): boolean {
  const secret = process.env.SYNC_INBOX_CRON_SECRET
  if (!secret) return false
  const auth = req.headers.get('authorization')
  const key = req.headers.get('x-api-key')
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : key
  return token === secret
}

export async function POST(req: NextRequest) {
  if (!cronAuth(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const now = new Date()

  // Scheduled website crawls share this every-minute cron call.
  const crawls = await runDueCrawlSchedules(now).catch((e) => {
    console.error('[crawl-schedule] Runner failed:', e)
    return { started: 0, failed: 0 }
  })

  // Find all active rules whose nextRunAt is due
  const due = await db
    .select()
    .from(recurringTickets)
    .where(
      and(
        eq(recurringTickets.isActive, true),
        isNotNull(recurringTickets.nextRunAt),
        lte(recurringTickets.nextRunAt, now)
      )
    )

  if (due.length === 0) {
    return NextResponse.json({ processed: 0, crawls })
  }

  let created = 0
  let failed = 0

  for (const rule of due) {
    try {
      // null: another cron call already made this ticket.
      if (await runRecurringRule(rule, now, 'scheduled')) created++
    } catch (err) {
      failed++
      console.error(`[recurring-tickets] Failed to process rule ${rule.id}:`, err)
    }
  }

  return NextResponse.json({ processed: due.length, created, failed, crawls })
}
