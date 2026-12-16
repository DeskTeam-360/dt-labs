import { NextResponse } from 'next/server'

import { auth } from '@/auth'

const TEAM = ['admin', 'operations', 'manager', 'staff']

/** The signed-in team member (never a customer), optionally limited to some roles. */
export async function teamSession(roles: string[] = TEAM) {
  const session = await auth()
  if (!session?.user?.id) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  const role = ((session.user as { role?: string }).role ?? '').toLowerCase()
  if (!roles.includes(role)) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { id: session.user.id, role }
}
