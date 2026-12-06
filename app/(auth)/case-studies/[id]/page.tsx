import { redirect } from 'next/navigation'

import { auth } from '@/auth'
import CaseStudyDetailContent from '@/components/content/case-studies/CaseStudyDetailContent'

export default async function CaseStudyPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user) redirect('/login')
  if (((session.user as { role?: string }).role ?? '').toLowerCase() === 'customer') redirect('/dashboard')
  const { id } = await params
  return <CaseStudyDetailContent id={id} user={session.user as { id: string }} />
}
