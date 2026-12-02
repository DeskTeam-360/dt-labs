import { eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { auth } from '@/auth'
import { cleanColor, cleanSign } from '@/lib/company-categories'
import { companyCategories, db } from '@/lib/db'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

async function editor(id: string) {
  const session = await auth()
  if (!session?.user?.id) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  const role = ((session.user as { role?: string }).role ?? '').toLowerCase()
  if (!['admin', 'operations'].includes(role)) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: NextResponse.json({ error: 'Invalid category' }, { status: 400 }) }
  return {}
}

/** PATCH /api/company-categories/{id} { title?, special_sign?, color?, sort_order? } (admin and operations). */
export async function PATCH(request: Request, ctx: Ctx) {
  const { id } = await ctx.params
  const s = await editor(id)
  if (s.error) return s.error
  const b = (await request.json().catch(() => ({}))) as { title?: unknown; special_sign?: unknown; color?: unknown; description?: unknown; sort_order?: unknown }
  const set: Partial<typeof companyCategories.$inferInsert> = { updatedAt: new Date() }
  if (b.title !== undefined) {
    const title = String(b.title ?? '').trim().slice(0, 100)
    if (!title) return NextResponse.json({ error: 'The title cannot be empty' }, { status: 400 })
    set.title = title
  }
  if (b.special_sign !== undefined) {
    const sign = cleanSign(b.special_sign)
    if (!sign) return NextResponse.json({ error: 'The sign cannot be empty (one to three letters)' }, { status: 400 })
    set.specialSign = sign
  }
  if (b.color !== undefined) set.color = cleanColor(b.color)
  if (b.description !== undefined) set.description = String(b.description ?? '').trim().slice(0, 2000)
  if (b.sort_order !== undefined) set.sortOrder = Math.max(0, Math.min(10000, Math.floor(Number(b.sort_order) || 0)))
  const [row] = await db.update(companyCategories).set(set).where(eq(companyCategories.id, id)).returning()
  if (!row) return NextResponse.json({ error: 'Category not found' }, { status: 404 })
  return NextResponse.json({ data: { id: row.id, title: row.title, special_sign: row.specialSign, color: row.color, description: row.description, sort_order: row.sortOrder } })
}

/** DELETE /api/company-categories/{id} - removes the category from every company that had it (admin and operations). */
export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params
  const s = await editor(id)
  if (s.error) return s.error
  const [row] = await db.delete(companyCategories).where(eq(companyCategories.id, id)).returning({ id: companyCategories.id })
  if (!row) return NextResponse.json({ error: 'Category not found' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
