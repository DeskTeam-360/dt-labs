import { startApiTimer } from '@/lib/api-timer'

export const dynamic = 'force-dynamic'

/** POST /api/v1/tickets/{id}/timer/start - starts the time tracker for the key's owner. Scope: `time:write`. See lib/api-timer.ts. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return startApiTimer(request, (await ctx.params).id)
}
