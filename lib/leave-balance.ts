import { and, desc, eq, gte, lte } from 'drizzle-orm'

import { db, holidays, leaveRequests, userLeaveBalances } from '@/lib/db'
import { LEAVE_TYPES, leaveBucket } from '@/lib/leave-types'
import { defaultCapacityFor, listYmd } from '@/lib/user-capacity'

/** Days per year everybody has, until an administrator or HR sets another number for a person. A kind that is not listed has no allowance. */
const DEFAULT_QUOTAS: Partial<Record<string, number>> = { flexible: 7, annual: 5 }

/**
 * Leave of one person in one year: the allowance per kind (set by an administrator or HR), the working days used by approved leave
 * (weekends and holidays do not count), what is left, and the approved leave itself.
 */
export async function loadLeaveBalance(userId: string, year: number) {
  const first = `${year}-01-01`
  const last = `${year}-12-31`
  const [quotaRows, leaves, holiRows] = await Promise.all([
    db.select().from(userLeaveBalances).where(and(eq(userLeaveBalances.userId, userId), eq(userLeaveBalances.year, year))),
    db
      .select()
      .from(leaveRequests)
      .where(and(eq(leaveRequests.userId, userId), eq(leaveRequests.status, 'approved'), lte(leaveRequests.startDate, last), gte(leaveRequests.endDate, first)))
      .orderBy(desc(leaveRequests.startDate)),
    db.select({ d: holidays.holidayDate }).from(holidays).where(and(gte(holidays.holidayDate, first), lte(holidays.holidayDate, last))),
  ])
  const holi = new Set(holiRows.map((h) => h.d))
  const history = leaves.map((l) => {
    const from = l.startDate < first ? first : l.startDate
    const to = l.endDate > last ? last : l.endDate
    const days = listYmd(from, to).filter((d) => defaultCapacityFor(d, holi).hours > 0).length
    return { id: l.id, leave_type: l.leaveType, start_date: l.startDate, end_date: l.endDate, reason: l.reason, days }
  })
  const balances = LEAVE_TYPES.map((t) => {
    const quota = quotaRows.find((q) => q.leaveType === t.value)?.quotaDays ?? DEFAULT_QUOTAS[t.value] ?? null
    const used = history.filter((h) => leaveBucket(h.leave_type) === t.value).reduce((n, h) => n + h.days, 0)
    return { leave_type: t.value, label: t.label, quota, used, remaining: quota === null ? null : quota - used }
  })
  return { year, balances, history }
}
