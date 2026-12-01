import { redirect } from 'next/navigation'

import { auth } from '@/auth'
import CompanyCategoriesContent from '@/components/content/company/CompanyCategoriesContent'

export const dynamic = 'force-dynamic'

export const metadata = { title: 'Company categories' }

export default async function CompanyCategoriesPage() {
  const session = await auth()
  if (!session?.user) redirect('/login')
  const role = ((session.user as { role?: string }).role ?? '').toLowerCase()
  if (!['admin', 'operations'].includes(role)) redirect('/dashboard')
  return <CompanyCategoriesContent user={session.user as { id: string; email?: string | null; name?: string | null; role?: string | null }} />
}
