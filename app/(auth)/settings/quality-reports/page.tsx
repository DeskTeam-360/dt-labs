import { redirect } from 'next/navigation'

import { auth } from '@/auth'
import QualityReportsContent from '@/components/content/quality/QualityReportsContent'
import { canSeeQuality } from '@/lib/quality-reports'

export default async function QualityReportsPage() {
  const session = await auth()
  if (!session?.user) redirect('/login')
  if (!canSeeQuality(((session.user as { role?: string }).role ?? '').toLowerCase())) redirect('/dashboard')
  return <QualityReportsContent user={session.user as { id: string }} />
}
