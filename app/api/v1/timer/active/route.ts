import { activeApiTimers } from '@/lib/api-timer'

export const dynamic = 'force-dynamic'

/** GET /api/v1/timer/active - the key owner's running timers and the job types. Scope: `time:write`. */
export async function GET(request: Request) {
  return activeApiTimers(request)
}
