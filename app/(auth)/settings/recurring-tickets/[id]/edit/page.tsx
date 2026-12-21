import { eq } from 'drizzle-orm'
import { redirect } from 'next/navigation'

import { auth } from '@/auth'
import RecurringTicketFormPage from '@/components/content/recurring-tickets/RecurringTicketFormPage'
import { db } from '@/lib/db'
import { recurringTickets } from '@/lib/db/schema'
import { ruleToFormValues } from '@/lib/recurring-ticket-form-values'

export default async function EditRecurringTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  const role = (session?.user as { role?: string })?.role?.toLowerCase()
  if (!session?.user || !['admin', 'operations', 'manager'].includes(role ?? '')) redirect('/settings/recurring-tickets')

  const { id } = await params
  const [row] = await db.select().from(recurringTickets).where(eq(recurringTickets.id, id)).limit(1)
  if (!row) redirect('/settings/recurring-tickets')

  return <RecurringTicketFormPage initialValues={ruleToFormValues(row)} />
}
