import { redirect } from 'next/navigation'

import { auth } from '@/auth'
import LeaveRequestContent from '@/components/content/leave/LeaveRequestContent'

export default async function LeaveRequestPage() {
  const session = await auth()
  if (!session?.user) redirect('/login')
  if (((session.user as { role?: string }).role ?? '').toLowerCase() === 'customer') redirect('/dashboard')
  return <LeaveRequestContent user={session.user} />
}
