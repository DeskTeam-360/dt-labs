import { NextResponse } from 'next/server'

import { auth } from '@/auth'
import { checkLeaveRange, findLeaveOverlaps } from '@/lib/leave-requests'
import { isValidYmd } from '@/lib/user-capacity'

export const dynamic = 'force-dynamic'

/** GET /api/leave-requests/overlap?from=YYYY-MM-DD&to=YYYY-MM-DD - colleagues already off in that range (a warning, not a block). */
export async function GET(request: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (((session.user as { role?: string }).role ?? '').toLowerCase() === 'customer') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const q = new URL(request.url).searchParams
  // An approver looks at a request of someone else: the colleagues around that person, whatever the dates (the request may already have started).
  const forUser = q.get('for_user')
  if (forUser) {
    const role = ((session.user as { role?: string }).role ?? '').toLowerCase()
    const from = q.get('from') ?? ''
    const to = q.get('to') ?? ''
    if (!['admin', 'operations', 'manager'].includes(role) || !isValidYmd(from) || !isValidYmd(to) || to < from) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
    return NextResponse.json({ data: await findLeaveOverlaps(from, to, forUser) })
  }
  const range = checkLeaveRange(q.get('from'), q.get('to'))
  if ('error' in range) return NextResponse.json({ error: range.error }, { status: 400 })
  return NextResponse.json({ data: await findLeaveOverlaps(range.from, range.to, session.user.id) })
}
