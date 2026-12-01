import { and, desc, eq, inArray, isNotNull, max } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { auth } from '@/auth'
import { loadCategoriesByCompany, setCompanyCategories } from '@/lib/company-categories'
import { companies, companyUsers, db, teams, tickets, users } from '@/lib/db'
import { revalidateTicketsLookupCatalog } from '@/lib/tickets-lookup-catalog-cache'
import { upsertCompanyUserMembership } from '@/lib/upsert-company-user-membership'
import { logUserCompanyChange } from '@/lib/user-company'
import { isUserInactive } from '@/lib/user-status'

function normalizeUuidBody(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v !== 'string') return null
  return v
}

function parseDisplayOrder(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n)) return null
  return Math.max(0, Math.min(100000, Math.floor(n)))
}

function parseActiveTime(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0
  return Math.min(99999, Math.max(0, Math.round(v * 100) / 100))
}

/** GET /api/companies - List companies */
export async function GET(request: Request) {
  const session = await auth()
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const url = new URL(request.url)
  const isActiveParam = url.searchParams.get('is_active')
  // Inactive companies disappear from every picker and filter; only Company management asks for them.
  const includeInactive = url.searchParams.get('include_inactive') === '1'

  const [rows, ticketActivity] = await Promise.all([
    db.select().from(companies).orderBy(desc(companies.createdAt)),
    db
      .select({
        companyId: tickets.companyId,
        lastTicketUpdate: max(tickets.updatedAt),
      })
      .from(tickets)
      .where(isNotNull(tickets.companyId))
      .groupBy(tickets.companyId),
  ])
  const companyIds = rows.map((r) => r.id)
  // Categories are for staff only.
  const viewerRole = ((session.user as { role?: string }).role ?? '').toLowerCase()
  const categoriesByCompany = viewerRole === 'customer' ? new Map<string, never[]>() : await loadCategoriesByCompany(companyIds)
  const leaderByCompany = new Map<string, string>()
  if (companyIds.length > 0) {
    const leaders = await db
      .select({ companyId: companyUsers.companyId, userId: companyUsers.userId })
      .from(companyUsers)
      .where(
        and(
          inArray(companyUsers.companyId, companyIds),
          eq(companyUsers.companyRole, 'company_admin')
        )
      )
    for (const row of leaders) {
      if (!leaderByCompany.has(row.companyId)) {
        leaderByCompany.set(row.companyId, row.userId)
      }
    }
  }

  const lastTicketByCompany = new Map<string, string | null>()
  for (const row of ticketActivity) {
    const cid = row.companyId
    if (!cid) continue
    const v = row.lastTicketUpdate
    lastTicketByCompany.set(
      cid,
      v instanceof Date ? v.toISOString() : v ? String(v) : null
    )
  }

  let filtered = rows
  if (isActiveParam !== null && isActiveParam !== undefined) {
    const active = isActiveParam === 'true'
    filtered = rows.filter((r) => r.isActive === active)
  } else if (!includeInactive) {
    filtered = rows.filter((r) => r.isActive !== false)
  }

  // The Active Manager column shows the name even when that person is no longer active (the picker lists only active people).
  const managerIds = [...new Set(filtered.map((r) => r.activeManagerId).filter((v): v is string => !!v))]
  const managerRows = managerIds.length
    ? await db.select({ id: users.id, fullName: users.fullName, email: users.email, status: users.status }).from(users).where(inArray(users.id, managerIds))
    : []
  const managerById = new Map(managerRows.map((m) => [m.id, m]))

  const data = filtered.map((r) => ({
    id: r.id,
    active_manager_name: r.activeManagerId ? (managerById.get(r.activeManagerId)?.fullName || managerById.get(r.activeManagerId)?.email || null) : null,
    active_manager_inactive: r.activeManagerId ? isUserInactive(managerById.get(r.activeManagerId)?.status) : false,
    name: r.name,
    email: r.email,
    created_by: leaderByCompany.get(r.id) ?? null,
    color: r.color,
    is_active: r.isActive ?? true,
    active_team_id: r.activeTeamId ?? null,
    active_manager_id: r.activeManagerId ?? null,
    active_time: r.activeTime ?? 0,
    display_order: r.displayOrder ?? null,
    is_customer: r.isCustomer ?? false,
    categories: categoriesByCompany.get(r.id) ?? [],
    category_ids: (categoriesByCompany.get(r.id) ?? []).map((c) => c.id),
    created_at: r.createdAt ? new Date(r.createdAt).toISOString() : '',
    updated_at: r.updatedAt ? new Date(r.updatedAt).toISOString() : '',
    last_ticket_updated_at: lastTicketByCompany.get(r.id) ?? null,
  }))

  return NextResponse.json({ data })
}

/** POST /api/companies - Create company */
export async function POST(request: Request) {
  const session = await auth()
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await request.json()
  const { name, email, is_active, color, leader_user_id } = body
  const activeTeamId = normalizeUuidBody(body.active_team_id)
  const activeManagerId = normalizeUuidBody(body.active_manager_id)
  const activeTime = parseActiveTime(body.active_time)
  const displayOrder = parseDisplayOrder(body.display_order)
  const isCustomerCompany = body.is_customer === true

  if (!name) {
    return NextResponse.json({ error: 'Name is required' }, { status: 400 })
  }
  if (leader_user_id) {
    if (typeof leader_user_id !== 'string') {
      return NextResponse.json({ error: 'Invalid leader_user_id' }, { status: 400 })
    }
    const [leader] = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.id, leader_user_id))
      .limit(1)
    if (!leader) {
      return NextResponse.json({ error: 'Company leader not found' }, { status: 404 })
    }
    if ((leader.role || '').toLowerCase() !== 'customer') {
      return NextResponse.json({ error: 'Company leader must be a customer user' }, { status: 400 })
    }
  }

  if (activeTeamId) {
    const [teamRow] = await db.select({ id: teams.id }).from(teams).where(eq(teams.id, activeTeamId)).limit(1)
    if (!teamRow) {
      return NextResponse.json({ error: 'Active team not found' }, { status: 400 })
    }
  }

  if (activeManagerId) {
    const [mgr] = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.id, activeManagerId))
      .limit(1)
    if (!mgr) {
      return NextResponse.json({ error: 'Active manager not found' }, { status: 404 })
    }
    if ((mgr.role || '').toLowerCase() === 'customer') {
      return NextResponse.json({ error: 'Active manager must be a non-customer user' }, { status: 400 })
    }
  }

  const [row] = await db
    .insert(companies)
    .values({
      name,
      email: email?.trim() || null,
      color: color || '#000000',
      isActive: is_active !== undefined ? is_active : true,
      activeTeamId,
      activeManagerId,
      activeTime,
      displayOrder,
      isCustomer: isCustomerCompany,
    })
    .returning()

  if (!row) {
    return NextResponse.json({ error: 'Failed to create company' }, { status: 500 })
  }

  if (leader_user_id) {
    const [prevLeader] = await db.select({ companyId: users.companyId }).from(users).where(eq(users.id, leader_user_id)).limit(1)
    await db
      .update(users)
      .set({ companyId: row.id, updatedAt: new Date() })
      .where(eq(users.id, leader_user_id))
    await logUserCompanyChange({ userId: leader_user_id, from: prevLeader?.companyId ?? null, to: row.id, source: 'company_leader', actorUserId: session.user.id })
    await upsertCompanyUserMembership({
      companyId: row.id,
      userId: leader_user_id,
      companyRole: 'company_admin',
    })
  }

  if (body.category_ids !== undefined) await setCompanyCategories(row.id, body.category_ids)

  revalidateTicketsLookupCatalog()
  return NextResponse.json(
    {
      data: {
        id: row.id,
        name: row.name,
        email: row.email,
        created_by: leader_user_id ?? null,
        color: row.color,
        is_active: row.isActive ?? true,
        active_team_id: row.activeTeamId ?? null,
        active_manager_id: row.activeManagerId ?? null,
        active_time: row.activeTime ?? 0,
        display_order: row.displayOrder ?? null,
        is_customer: row.isCustomer ?? false,
        created_at: row.createdAt ? new Date(row.createdAt).toISOString() : '',
        updated_at: row.updatedAt ? new Date(row.updatedAt).toISOString() : '',
        last_ticket_updated_at: null,
      },
      success: true,
    },
    { status: 201 }
  )
}
