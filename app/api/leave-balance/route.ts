import { and, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { db, userLeaveBalances, users } from '@/lib/db'
import { loadLeaveBalance } from '@/lib/leave-balance'
import { isLeaveManager } from '@/lib/leave-requests'
import { LEAVE_TYPES } from '@/lib/leave-types'
import { teamSession } from '@/lib/team-session'
import { wibTodayYmd } from '@/lib/user-capacity'

export const dynamic = 'force-dynamic'

const yearOf = (v: unknown) => {
  const n = Number(v)
  return Number.isInteger(n) && n >= 2020 && n <= 2100 ? n : Number(wibTodayYmd().slice(0, 4))
}
const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v)

/** GET /api/leave-balance?user_id=&year= - your own leave balance; administrators and operations (HR) may read anyone's. */
export async function GET(request: Request) {
  const me = await teamSession()
  if (me.error) return me.error
  const sp = new URL(request.url).searchParams
  const userId = sp.get('user_id') || me.id
  if (!isId(userId)) return NextResponse.json({ error: 'Invalid person' }, { status: 400 })
  if (userId !== me.id && !isLeaveManager(me.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  return NextResponse.json({ ...(await loadLeaveBalance(userId, yearOf(sp.get('year')))), can_edit: isLeaveManager(me.role) })
}

/** PUT /api/leave-balance { user_id, year, quotas: { annual: 12, sick: null, ... } } - administrators and operations (HR). null removes the allowance. */
export async function PUT(request: Request) {
  const me = await teamSession(['admin', 'operations'])
  if (me.error) return me.error
  const b = (await request.json().catch(() => ({}))) as { user_id?: unknown; year?: unknown; quotas?: Record<string, unknown> }
  const userId = String(b.user_id ?? '')
  if (!isId(userId)) return NextResponse.json({ error: 'Invalid person' }, { status: 400 })
  const [person] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1)
  if (!person) return NextResponse.json({ error: 'Person not found' }, { status: 404 })
  const year = yearOf(b.year)
  const changes: { type: string; days: number | null }[] = []
  for (const t of LEAVE_TYPES) {
    if (!b.quotas || !(t.value in b.quotas)) continue
    const raw = b.quotas[t.value]
    if (raw === null || raw === '') changes.push({ type: t.value, days: null })
    else {
      const n = Number(raw)
      if (!Number.isInteger(n) || n < 0 || n > 366) return NextResponse.json({ error: `${t.label}: give a whole number of days from 0 to 366` }, { status: 400 })
      changes.push({ type: t.value, days: n })
    }
  }
  await db.transaction(async (tx) => {
    for (const c of changes) {
      if (c.days === null) await tx.delete(userLeaveBalances).where(and(eq(userLeaveBalances.userId, userId), eq(userLeaveBalances.year, year), eq(userLeaveBalances.leaveType, c.type)))
      else
        await tx
          .insert(userLeaveBalances)
          .values({ userId, year, leaveType: c.type, quotaDays: c.days, updatedBy: me.id })
          .onConflictDoUpdate({ target: [userLeaveBalances.userId, userLeaveBalances.year, userLeaveBalances.leaveType], set: { quotaDays: c.days, updatedBy: me.id, updatedAt: new Date() } })
    }
  })
  return NextResponse.json({ ok: true })
}
