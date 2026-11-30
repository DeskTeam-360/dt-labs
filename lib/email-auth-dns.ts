import { resolveTxt } from 'node:dns/promises'

import { registrableDomain } from '@/lib/domain-expiry'

/** Names mail providers commonly give their DKIM key (name._domainkey.domain). DKIM cannot be asked for without the name, so these are tried. */
const DKIM_SELECTORS = ['google', 'default', 'selector1', 'selector2', 'k1', 'k2', 'k3', 's1', 's2', 'mail', 'smtp', 'dkim', 'mandrill', 'mxvault', 'zoho', 'sendgrid', 'smtpapi', 'mailgun', 'pm', 'cm', 'email', 'everlytickey1', 'scph0224']

const txt = async (name: string): Promise<string[]> => {
  try {
    const rows = await resolveTxt(name)
    return rows.map((r) => r.join(''))
  } catch {
    return []
  }
}

export type EmailAuth = {
  domain: string
  spf: { found: boolean; record: string | null; multiple: boolean; weak: boolean }
  dmarc: { found: boolean; policy: string | null }
  dkim: { found: string[] }
}

/** What the DNS of a domain says about who may send its email: SPF, DMARC, and DKIM under the usual key names. */
export async function lookupEmailAuth(host: string): Promise<EmailAuth> {
  const domain = registrableDomain(host)
  const [root, dmarcRows, ...dkimRows] = await Promise.all([txt(domain), txt(`_dmarc.${domain}`), ...DKIM_SELECTORS.map((s) => txt(`${s}._domainkey.${domain}`))])

  const spfRecords = root.filter((r) => /^v=spf1\b/i.test(r.trim()))
  const spf = spfRecords[0] ?? null
  const dmarc = dmarcRows.find((r) => /^v=DMARC1\b/i.test(r.trim())) ?? null
  const policy = dmarc ? (/(?:^|;)\s*p=([a-z]+)/i.exec(dmarc)?.[1]?.toLowerCase() ?? null) : null

  return {
    domain,
    spf: { found: spfRecords.length > 0, record: spf, multiple: spfRecords.length > 1, weak: !!spf && /(^|\s)\+all\b|(^|\s)\?all\b/i.test(spf) },
    dmarc: { found: !!dmarc, policy },
    dkim: { found: DKIM_SELECTORS.filter((_, i) => dkimRows[i].some((r) => /v=DKIM1|p=/i.test(r) || r.length > 0)) },
  }
}
