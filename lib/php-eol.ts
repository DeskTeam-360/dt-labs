/**
 * When each PHP branch stops getting security fixes (php.net/supported-versions). A branch that is not in the list and is newer than
 * the newest one here is taken as supported; an older one as ended. Update the list when a new branch comes out.
 */
const SECURITY_SUPPORT_ENDS: Record<string, string> = {
  '7.4': '2022-11-28',
  '8.0': '2023-11-26',
  '8.1': '2025-12-31',
  '8.2': '2026-12-31',
  '8.3': '2027-12-31',
  '8.4': '2028-12-31',
}

const DAY_MS = 86400000

export type PhpSupport = { branch: string; ends: string | null; daysLeft: number | null; state: 'supported' | 'ending' | 'ended' | 'unknown' }

/** Support state of a PHP version string such as "8.2.36", looked at `now`; "ending" means support stops within `warnDays`. */
export function phpSupport(version: string | null | undefined, now: Date = new Date(), warnDays = 120): PhpSupport {
  const m = /^(\d+)\.(\d+)/.exec(version ?? '')
  if (!m) return { branch: version ?? '', ends: null, daysLeft: null, state: 'unknown' }
  const branch = `${m[1]}.${m[2]}`
  const ends = SECURITY_SUPPORT_ENDS[branch]
  if (!ends) {
    const newest = Math.max(...Object.keys(SECURITY_SUPPORT_ENDS).map((b) => Number(b)))
    return Number(branch) > newest ? { branch, ends: null, daysLeft: null, state: 'supported' } : { branch, ends: null, daysLeft: null, state: 'ended' }
  }
  const daysLeft = Math.ceil((Date.parse(`${ends}T23:59:59Z`) - now.getTime()) / DAY_MS)
  return { branch, ends, daysLeft, state: daysLeft < 0 ? 'ended' : daysLeft <= warnDays ? 'ending' : 'supported' }
}
