import { redirect } from 'next/navigation'

import { auth } from '@/auth'
import LeaveRequestContent from '@/components/content/leave/LeaveRequestContent'

export default async function LeaveRequestPage() {
  const session = await auth()
  if (!session?.user) redirect('/login')
  const role = ((session.user as { role?: string }).role ?? '').toLowerCase()
  // Administrators and operations (HR) only; everybody else asks from the calendar.
  if (role !== 'admin' && role !== 'operations') redirect('/calendar')
  return <LeaveRequestContent user={session.user} />
}
