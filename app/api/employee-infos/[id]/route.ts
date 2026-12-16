import { eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { db, employeeInfos } from '@/lib/db'
import { parseEmployeeInfo } from '@/lib/employee-info'
import { teamSession } from '@/lib/team-session'

type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: Request, ctx: Ctx) {
  const me = await teamSession(['admin', 'operations'])
  if (me.error) return me.error
  const { id } = await ctx.params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid entry' }, { status: 400 })
  const parsed = parseEmployeeInfo(await request.json().catch(() => ({})))
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  await db.update(employeeInfos).set({ ...parsed.values, updatedBy: me.id, updatedAt: new Date() }).where(eq(employeeInfos.id, id))
  return NextResponse.json({ ok: true })
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const me = await teamSession(['admin', 'operations'])
  if (me.error) return me.error
  const { id } = await ctx.params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid entry' }, { status: 400 })
  await db.delete(employeeInfos).where(eq(employeeInfos.id, id))
  return NextResponse.json({ ok: true })
}
