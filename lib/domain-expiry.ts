/** The registration expiry date of a domain, read from RDAP (the registries' own lookup service). Returns null when it cannot be read. */

const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'edu', 'ac', 'or', 'ne', 'go'])

/** The registrable part of a host: "www.shop.example.com" gives "example.com", "www.example.co.uk" gives "example.co.uk". */
export function registrableDomain(host: string): string {
  const labels = host.toLowerCase().replace(/^www\./, '').split('.').filter(Boolean)
  if (labels.length <= 2) return labels.join('.')
  const tld = labels[labels.length - 1]
  const sld = labels[labels.length - 2]
  return tld.length === 2 && SECOND_LEVEL.has(sld) ? labels.slice(-3).join('.') : labels.slice(-2).join('.')
}

export async function domainExpiry(host: string): Promise<{ domain: string; expires: Date | null; error: string | null }> {
  const domain = registrableDomain(host)
  if (!domain || !domain.includes('.')) return { domain, expires: null, error: 'not a domain name' }
  try {
    // rdap.org sends the question on to the registry that holds the domain.
    const res = await fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
      redirect: 'follow',
      signal: AbortSignal.timeout(12000),
      headers: { Accept: 'application/rdap+json, application/json', 'User-Agent': 'DeskTeam360-Maintenance/1.0' },
    })
    if (!res.ok) return { domain, expires: null, error: `the registry answered HTTP ${res.status}` }
    const j = (await res.json()) as { events?: { eventAction?: string; eventDate?: string }[] }
    const e = (j.events ?? []).find((x) => /expiration/i.test(x.eventAction ?? ''))
    const d = e?.eventDate ? new Date(e.eventDate) : null
    return d && !Number.isNaN(d.getTime()) ? { domain, expires: d, error: null } : { domain, expires: null, error: 'the registry does not publish an expiry date' }
  } catch (err) {
    return { domain, expires: null, error: err instanceof Error ? err.message : 'lookup failed' }
  }
}
