import { eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'

import { auth } from '@/auth'
import { canAccessRecurringTickets } from '@/lib/auth-utils'
import { db, recurringTickets } from '@/lib/db'
import { runRecurringRule } from '@/lib/recurring-ticket-run'

/**
 * POST /api/recurring-tickets/[id]/run-now   body: { mode?: 'just_run' | 'advance' }
 * - just_run (default): create the ticket now and leave the schedule exactly as it is.
 * - advance: the ticket counts as the next scheduled run, so the schedule moves on to the occurrence after it.
 *   The next run only ever moves forward.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!canAccessRecurringTickets((session.user as { role?: string }).role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { id } = await params
  const [rule] = await db.select().from(recurringTickets).where(eq(recurringTickets.id, id)).limit(1)
  if (!rule) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const body = (await req.json().catch(() => ({}))) as { mode?: string }

  try {
    const made = await runRecurringRule(rule, new Date(), body.mode === 'advance' ? 'advance' : 'just_run')
    if (!made) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json({ ok: true, ticketId: made.ticketId })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed' }, { status: 500 })
  }
}
