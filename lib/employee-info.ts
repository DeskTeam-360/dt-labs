export function parseEmployeeInfo(body: unknown): { error: string } | { values: { title: string; groupName: string; content: string; sortOrder: number } } {
  const b = (body ?? {}) as Record<string, unknown>
  const title = String(b.title ?? '').trim().slice(0, 200)
  const groupName = String(b.group ?? '').trim().slice(0, 100)
  if (!title) return { error: 'Enter a title' }
  if (!groupName) return { error: 'Enter a group' }
  const sortOrder = b.order === undefined || b.order === null || b.order === '' ? 0 : Number(b.order)
  if (!Number.isInteger(sortOrder) || Math.abs(sortOrder) > 1_000_000) return { error: 'Order must be a whole number' }
  return { values: { title, groupName, content: String(b.content ?? '').slice(0, 500_000), sortOrder } }
}
