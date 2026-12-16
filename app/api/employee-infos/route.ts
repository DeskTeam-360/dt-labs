import { asc } from 'drizzle-orm'
import { NextResponse } from 'next/server'

import { db, employeeInfos } from '@/lib/db'
import { parseEmployeeInfo } from '@/lib/employee-info'
import { teamSession } from '@/lib/team-session'

export const dynamic = 'force-dynamic'

/** GET /api/employee-infos - every entry, by order then title (team). */
export async function GET() {
  const me = await teamSession()
  if (me.error) return me.error
  const rows = await db.select().from(employeeInfos).orderBy(asc(employeeInfos.sortOrder), asc(employeeInfos.title))
  return NextResponse.json({
    data: rows.map((r) => ({ id: r.id, title: r.title, group: r.groupName, content: r.content, order: r.sortOrder })),
    can_edit: me.role === 'admin' || me.role === 'operations',
  })
}

/** POST /api/employee-infos { title, group, content, order } - administrators and operations (HR). */
export async function POST(request: Request) {
  const me = await teamSession(['admin', 'operations'])
  if (me.error) return me.error
  const parsed = parseEmployeeInfo(await request.json().catch(() => ({})))
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const [row] = await db.insert(employeeInfos).values({ ...parsed.values, updatedBy: me.id }).returning({ id: employeeInfos.id })
  return NextResponse.json({ id: row.id }, { status: 201 })
}
