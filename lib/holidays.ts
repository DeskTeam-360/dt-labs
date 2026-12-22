import { and, eq, inArray, sql } from 'drizzle-orm'

import { db, holidays, userDailyCapacity } from '@/lib/db'
import { defaultCapacityFor, listYmd } from '@/lib/user-capacity'

export const MAX_HOLIDAY_DAYS = 31

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Sets the automatic (not entered by hand) capacity of these dates to the default of the day. */
async function resetAutoRows(tx: Tx, dates: string[]) {
  const rows = await tx.select({ d: holidays.holidayDate }).from(holidays).where(inArray(holidays.holidayDate, dates))
  const holi = new Set(rows.map((r) => r.d))
  for (const d of dates) {
    const def = defaultCapacityFor(d, holi)
    await tx
      .update(userDailyCapacity)
      .set({ hours: String(def.hours), reason: def.reason, updatedAt: new Date() })
      .where(and(eq(userDailyCapacity.capacityDate, d), eq(userDailyCapacity.source, 'auto')))
  }
}

/**
 * Saves a public holiday on every day from..to. This one list is used by the Calendar, Team Availability and leave balances.
 * `replaceDate`: the day that is being edited; it is removed when it is not part of the new dates.
 */
export async function saveHoliday(h: { from: string; to: string; name: string; replaceDate?: string | null; by: string }) {
  const days = listYmd(h.from, h.to)
  await db.transaction(async (tx) => {
    const moved = h.replaceDate && !days.includes(h.replaceDate) ? h.replaceDate : null
    if (moved) await tx.delete(holidays).where(eq(holidays.holidayDate, moved))
    await tx
      .insert(holidays)
      .values(days.map((d) => ({ holidayDate: d, name: h.name, createdBy: h.by })))
      .onConflictDoUpdate({ target: holidays.holidayDate, set: { name: sql`excluded.name` } })
    await resetAutoRows(tx, moved ? [...days, moved] : days)
  })
}

export async function removeHoliday(date: string) {
  await db.transaction(async (tx) => {
    await tx.delete(holidays).where(eq(holidays.holidayDate, date))
    await resetAutoRows(tx, [date])
  })
}
