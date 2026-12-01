import { asc, eq, inArray } from 'drizzle-orm'

import { companyCategories, companyCategoryLinks, db } from '@/lib/db'

/** What staff see next to a company: the sign as a coloured badge, the title as its hint. */
export type CompanyCategoryBadge = { id: string; title: string; sign: string; color: string }

export const MAX_SIGN_LENGTH = 3
const HEX = /^#[0-9a-f]{6}$/i

/** The sign of a category: trimmed, at most three characters (counted as letters, so an emoji is one). */
export function cleanSign(input: unknown): string {
  return [...String(input ?? '').trim()].slice(0, MAX_SIGN_LENGTH).join('')
}

export const cleanColor = (input: unknown, fallback = '#1677ff'): string => (typeof input === 'string' && HEX.test(input.trim()) ? input.trim() : fallback)

/** The categories of each of these companies (ordered by the category's order, then title). Companies without any are left out of the map. */
export async function loadCategoriesByCompany(companyIds: string[]): Promise<Map<string, CompanyCategoryBadge[]>> {
  const out = new Map<string, CompanyCategoryBadge[]>()
  const ids = [...new Set(companyIds.filter(Boolean))]
  if (ids.length === 0) return out
  const rows = await db
    .select({ companyId: companyCategoryLinks.companyId, id: companyCategories.id, title: companyCategories.title, sign: companyCategories.specialSign, color: companyCategories.color })
    .from(companyCategoryLinks)
    .innerJoin(companyCategories, eq(companyCategoryLinks.categoryId, companyCategories.id))
    .where(inArray(companyCategoryLinks.companyId, ids))
    .orderBy(asc(companyCategories.sortOrder), asc(companyCategories.title))
  for (const r of rows) {
    const list = out.get(r.companyId) ?? []
    list.push({ id: r.id, title: r.title, sign: r.sign, color: r.color })
    out.set(r.companyId, list)
  }
  return out
}

/** Gives a company exactly these categories (unknown ids are ignored). */
export async function setCompanyCategories(companyId: string, categoryIds: unknown): Promise<void> {
  const wanted = [...new Set((Array.isArray(categoryIds) ? categoryIds : []).map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x)))]
  const valid = wanted.length > 0 ? (await db.select({ id: companyCategories.id }).from(companyCategories).where(inArray(companyCategories.id, wanted))).map((r) => r.id) : []
  await db.transaction(async (tx) => {
    await tx.delete(companyCategoryLinks).where(eq(companyCategoryLinks.companyId, companyId))
    if (valid.length > 0) await tx.insert(companyCategoryLinks).values(valid.map((categoryId) => ({ companyId, categoryId })))
  })
}
