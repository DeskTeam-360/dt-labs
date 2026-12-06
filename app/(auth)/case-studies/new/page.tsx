import { redirect } from 'next/navigation'

import { auth } from '@/auth'
import CaseStudyEditorContent from '@/components/content/case-studies/CaseStudyEditorContent'
import { isCaseStudyWriter } from '@/lib/case-studies'

export default async function NewCaseStudyPage() {
  const session = await auth()
  if (!session?.user) redirect('/login')
  if (!isCaseStudyWriter(((session.user as { role?: string }).role ?? '').toLowerCase())) redirect('/reference?tab=case-studies')
  return <CaseStudyEditorContent user={session.user as { id: string }} />
}
