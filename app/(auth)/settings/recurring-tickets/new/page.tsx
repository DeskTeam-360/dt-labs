import { eq } from 'drizzle-orm'
import { redirect } from 'next/navigation'

import { auth } from '@/auth'
import RecurringTicketFormPage from '@/components/content/recurring-tickets/RecurringTicketFormPage'
import { db } from '@/lib/db'
import { recurringTickets } from '@/lib/db/schema'
import { ruleToDuplicateValues } from '@/lib/recurring-ticket-form-values'

/** ?from=<rule id> opens the form filled in from that rule (Duplicate). */
export default async function NewRecurringTicketPage({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  const session = await auth()
  const role = (session?.user as { role?: string })?.role?.toLowerCase()
  if (!session?.user || !['admin', 'operations', 'manager'].includes(role ?? '')) redirect('/settings/recurring-tickets')

  const { from } = await searchParams
  if (typeof from === 'string' && /^[0-9a-f-]{36}$/i.test(from)) {
    const [row] = await db.select().from(recurringTickets).where(eq(recurringTickets.id, from)).limit(1)
    if (row) return <RecurringTicketFormPage initialValues={ruleToDuplicateValues(row)} duplicateOf={row.title} />
  }

  return <RecurringTicketFormPage initialValues={null} />
}
