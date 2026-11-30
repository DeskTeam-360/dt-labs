/** The pages of a website that are always shown in the maintenance sample: up to three paths such as "/about". */
export const MAX_SAMPLE_PATHS = 3

/** Turns what was typed ("/about", "about", "https://site.com/about/?x=1") into clean paths: starts with "/", no query, no #, no duplicates, at most three. */
export function normalizeSamplePaths(input: unknown): string[] {
  const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split(/[\n,]+/) : []
  const out: string[] = []
  for (const r of raw) {
    let s = String(r ?? '').trim()
    if (!s) continue
    if (/^https?:\/\//i.test(s)) {
      try {
        s = new URL(s).pathname
      } catch {
        continue
      }
    }
    s = s.replace(/[?#].*$/, '')
    if (!s.startsWith('/')) s = `/${s}`
    s = s.replace(/\/{2,}/g, '/').slice(0, 200)
    if (s.length > 1) s = s.replace(/\/+$/, '')
    if (s === '/' || out.some((o) => o.toLowerCase() === s.toLowerCase())) continue
    out.push(s)
    if (out.length >= MAX_SAMPLE_PATHS) break
  }
  return out
}

/** The same page written two ways ("/About/" and "/about") compares equal. */
export const pathKey = (path: string): string => (path.length > 1 ? path.replace(/\/+$/, '') : path).toLowerCase()
