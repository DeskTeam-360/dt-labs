import { and, gte, lte } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { auth } from '@/auth'
import { isAdminOrOperations } from '@/lib/auth-utils'
import { db, holidays } from '@/lib/db'
import { MAX_HOLIDAY_DAYS, removeHoliday, saveHoliday } from '@/lib/holidays'
import { isValidYmd, listYmd } from '@/lib/user-capacity'

async function requireManager() {
  const session = await auth()
  if (!session?.user?.id) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  if (!isAdminOrOperations((session.user as { role?: string }).role)) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { userId: session.user.id }
}

/** GET /api/holidays?year=YYYY (admin and operations) */
export async function GET(request: Request) {
  const gate = await requireManager()
  if (gate.error) return gate.error
  const year = new URL(request.url).searchParams.get('year') ?? String(new Date().getUTCFullYear())
  if (!/^\d{4}$/.test(year)) return NextResponse.json({ error: 'year must be YYYY' }, { status: 400 })
  const rows = await db
    .select({ date: holidays.holidayDate, name: holidays.name })
    .from(holidays)
    .where(and(gte(holidays.holidayDate, `${year}-01-01`), lte(holidays.holidayDate, `${year}-12-31`)))
    .orderBy(holidays.holidayDate)
  return NextResponse.json({ year, holidays: rows })
}

/**
 * POST /api/holidays { date, name, end_date?, replace_date? } (admin and operations)
 * Saves the holiday on date..end_date and sets automatic capacity to 0. replace_date: the day being edited, when it moves.
 */
export async function POST(request: Request) {
  const gate = await requireManager()
  if (gate.error) return gate.error
  const body = (await request.json().catch(() => null)) as { date?: unknown; end_date?: unknown; replace_date?: unknown; name?: unknown } | null
  const name = String(body?.name ?? '').trim().slice(0, 255)
  const from = body?.date
  const to = body?.end_date ?? from
  if (!isValidYmd(from) || !isValidYmd(to) || !name) {
    return NextResponse.json({ error: 'date (YYYY-MM-DD) and name are required' }, { status: 400 })
  }
  if (to < from) return NextResponse.json({ error: 'The end date is before the start date' }, { status: 400 })
  if (listYmd(from, to).length > MAX_HOLIDAY_DAYS) return NextResponse.json({ error: `A holiday can be at most ${MAX_HOLIDAY_DAYS} days` }, { status: 400 })
  const replaceDate = body?.replace_date ?? null
  if (replaceDate !== null && !isValidYmd(replaceDate)) return NextResponse.json({ error: 'replace_date must be YYYY-MM-DD' }, { status: 400 })
  await saveHoliday({ from, to, name, replaceDate, by: gate.userId })
  return NextResponse.json({ ok: true })
}

/** DELETE /api/holidays?date=YYYY-MM-DD (admin and operations) */
export async function DELETE(request: Request) {
  const gate = await requireManager()
  if (gate.error) return gate.error
  const date = new URL(request.url).searchParams.get('date')
  if (!isValidYmd(date)) return NextResponse.json({ error: 'date must be YYYY-MM-DD' }, { status: 400 })
  await removeHoliday(date)
  return NextResponse.json({ ok: true })
}
