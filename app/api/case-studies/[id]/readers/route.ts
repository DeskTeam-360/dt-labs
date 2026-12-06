import { and, eq, isNull, ne, or } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { auth } from '@/auth'
import { isCaseStudyWriter } from '@/lib/case-studies'
import { caseStudyReads, db, users } from '@/lib/db'

export const dynamic = 'force-dynamic'

/** GET /api/case-studies/{id}/readers - who opened it (when, how often) and which active staff did not. Administrators, operations, managers. */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await auth()
  const role = ((session?.user as { role?: string } | undefined)?.role ?? '').toLowerCase()
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isCaseStudyWriter(role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const { id } = await ctx.params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const staff = await db
    .select({ id: users.id, fullName: users.fullName, email: users.email, role: users.role })
    .from(users)
    .where(and(ne(users.role, 'customer'), or(eq(users.status, 'active'), isNull(users.status))))
  const reads = await db.select().from(caseStudyReads).where(eq(caseStudyReads.caseStudyId, id))
  const readBy = new Map(reads.map((r) => [r.userId, r]))
  const name = (u: { fullName: string | null; email: string }) => u.fullName || u.email
  const readers = reads
    .map((r) => {
      const u = staff.find((s) => s.id === r.userId)
      return u ? { user_id: u.id, name: name(u), role: u.role, first_read_at: new Date(r.firstReadAt).toISOString(), last_read_at: new Date(r.lastReadAt).toISOString(), read_count: r.readCount } : null
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.first_read_at.localeCompare(b.first_read_at))
  const notRead = staff.filter((u) => !readBy.has(u.id)).map((u) => ({ user_id: u.id, name: name(u), role: u.role })).sort((a, b) => a.name.localeCompare(b.name))
  return NextResponse.json({ readers, not_read: notRead, total_staff: staff.length })
}
