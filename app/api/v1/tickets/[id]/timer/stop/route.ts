import { stopApiTimer } from '@/lib/api-timer'

export const dynamic = 'force-dynamic'

/** POST /api/v1/tickets/{id}/timer/stop - stops a running timer of the key's owner (a work note is required). Scope: `time:write`. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return stopApiTimer(request, (await ctx.params).id)
}
