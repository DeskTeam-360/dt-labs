import { redirect } from 'next/navigation'

import { auth } from '@/auth'
import TimersContent from '@/components/content/timers/TimersContent'

export default async function Page() {
  const session = await auth()
  if (!session?.user) redirect('/login')
  if (((session.user as { role?: string }).role ?? '').toLowerCase() === 'customer') redirect('/dashboard')
  return <TimersContent user={session.user as { id: string; email?: string | null; name?: string | null; role?: string | null }} />
}
