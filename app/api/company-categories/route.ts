import { asc, sql } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { auth } from '@/auth'
import { cleanColor, cleanSign } from '@/lib/company-categories'
import { companyCategories, db } from '@/lib/db'

export const dynamic = 'force-dynamic'

const canEdit = (role: string) => ['admin', 'operations'].includes(role)

async function staff() {
  const session = await auth()
  if (!session?.user?.id) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  const role = ((session.user as { role?: string }).role ?? '').toLowerCase()
  if (role === 'customer') return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { role }
}

/** GET /api/company-categories - every category with how many companies have it (staff). */
export async function GET() {
  const s = await staff()
  if (s.error) return s.error
  const rows = await db
    .select({
      id: companyCategories.id,
      title: companyCategories.title,
      sign: companyCategories.specialSign,
      color: companyCategories.color,
      description: companyCategories.description,
      sortOrder: companyCategories.sortOrder,
      companies: sql<number>`(SELECT count(*)::int FROM company_category_links l WHERE l.category_id = ${companyCategories.id})`,
    })
    .from(companyCategories)
    .orderBy(asc(companyCategories.sortOrder), asc(companyCategories.title))
  return NextResponse.json({ data: rows.map((r) => ({ id: r.id, title: r.title, special_sign: r.sign, color: r.color, description: r.description, sort_order: r.sortOrder, company_count: r.companies })) })
}

/** POST /api/company-categories { title, special_sign (up to 3 characters), color?, description?, sort_order? } (admin and operations). */
export async function POST(request: Request) {
  const s = await staff()
  if (s.error) return s.error
  if (!canEdit(s.role as string)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const b = (await request.json().catch(() => ({}))) as { title?: unknown; special_sign?: unknown; color?: unknown; description?: unknown; sort_order?: unknown }
  const title = String(b.title ?? '').trim().slice(0, 100)
  const sign = cleanSign(b.special_sign)
  if (!title) return NextResponse.json({ error: 'Give the category a title' }, { status: 400 })
  if (!sign) return NextResponse.json({ error: 'Give the category a sign of one to three letters' }, { status: 400 })
  const [row] = await db
    .insert(companyCategories)
    .values({ title, specialSign: sign, color: cleanColor(b.color), description: String(b.description ?? '').trim().slice(0, 2000), sortOrder: Math.max(0, Math.min(10000, Math.floor(Number(b.sort_order) || 0))) })
    .returning()
  return NextResponse.json({ data: { id: row.id, title: row.title, special_sign: row.specialSign, color: row.color, description: row.description, sort_order: row.sortOrder, company_count: 0 } }, { status: 201 })
}
