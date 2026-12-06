import { NextResponse } from 'next/server'

import { auth } from '@/auth'
import { loadApprovers } from '@/lib/leave-requests'

export const dynamic = 'force-dynamic'

/** GET /api/leave-requests/approvers - the administrators and managers a leave request can be sent to (staff only, never yourself). */
export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (((session.user as { role?: string }).role ?? '').toLowerCase() === 'customer') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  return NextResponse.json({ data: await loadApprovers(session.user.id) })
}
