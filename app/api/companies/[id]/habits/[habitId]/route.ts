import { and, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { companyHabits, db } from '@/lib/db'
import { teamSession } from '@/lib/team-session'

type Ctx = { params: Promise<{ id: string; habitId: string }> }

export async function PATCH(request: Request, ctx: Ctx) {
  const me = await teamSession(['admin', 'operations', 'manager'])
  if (me.error) return me.error
  const { id, habitId } = await ctx.params
  const b = (await request.json().catch(() => ({}))) as { content?: unknown }
  const content = String(b.content ?? '').trim().slice(0, 10000)
  if (!content) return NextResponse.json({ error: 'Write the habit first' }, { status: 400 })
  await db.update(companyHabits).set({ content, updatedAt: new Date() }).where(and(eq(companyHabits.id, habitId), eq(companyHabits.companyId, id)))
  return NextResponse.json({ ok: true })
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const me = await teamSession(['admin', 'operations', 'manager'])
  if (me.error) return me.error
  const { id, habitId } = await ctx.params
  await db.delete(companyHabits).where(and(eq(companyHabits.id, habitId), eq(companyHabits.companyId, id)))
  return NextResponse.json({ ok: true })
}
