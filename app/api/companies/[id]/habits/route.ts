import { asc, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { companyHabits, db } from '@/lib/db'
import { teamSession } from '@/lib/team-session'

type Ctx = { params: Promise<{ id: string }> }

/** GET /api/companies/[id]/habits - the company's habits, oldest first (team). */
export async function GET(_request: Request, ctx: Ctx) {
  const me = await teamSession()
  if (me.error) return me.error
  const rows = await db.select({ id: companyHabits.id, content: companyHabits.content }).from(companyHabits).where(eq(companyHabits.companyId, (await ctx.params).id)).orderBy(asc(companyHabits.createdAt))
  return NextResponse.json({ data: rows })
}

/** POST /api/companies/[id]/habits { content } - admins, operations and managers. */
export async function POST(request: Request, ctx: Ctx) {
  const me = await teamSession(['admin', 'operations', 'manager'])
  if (me.error) return me.error
  const b = (await request.json().catch(() => ({}))) as { content?: unknown }
  const content = String(b.content ?? '').trim().slice(0, 10000)
  if (!content) return NextResponse.json({ error: 'Write the habit first' }, { status: 400 })
  const [row] = await db.insert(companyHabits).values({ companyId: (await ctx.params).id, content, createdBy: me.id }).returning({ id: companyHabits.id })
  return NextResponse.json({ id: row.id }, { status: 201 })
}
