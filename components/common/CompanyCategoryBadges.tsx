'use client'

import { Tooltip } from 'antd'

import type { CompanyCategoryBadge } from '@/lib/company-categories'

/** Black or white text, whichever reads better on the badge colour. */
export function readableTextColor(hex: string): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim())
  if (!m) return '#ffffff'
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16))
  return (r * 299 + g * 587 + b * 114) / 1000 > 160 ? '#1f1f1f' : '#ffffff'
}

/** One badge: the sign (up to three letters) on the category's colour; the title shows on hover. */
export function CompanyCategoryBadgeChip({ sign, color, title }: { sign: string; color: string; title?: string }) {
  const chip = (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        height: 16,
        minWidth: 22,
        padding: '0 5px',
        borderRadius: 4,
        background: color,
        color: readableTextColor(color),
        fontSize: 10,
        fontWeight: 700,
        lineHeight: '16px',
        letterSpacing: 0.3,
        textAlign: 'center',
        whiteSpace: 'nowrap',
      }}
    >
      {sign}
    </span>
  )
  return title ? <Tooltip title={title}>{chip}</Tooltip> : chip
}

/** The categories of a company as small badges next to its name. Shown to staff only: the API sends nothing to customers, so there is nothing to show. */
export default function CompanyCategoryBadges({ categories }: { categories?: CompanyCategoryBadge[] | null }) {
  if (!categories || categories.length === 0) return null
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, marginLeft: 6, marginRight: 4, verticalAlign: 'middle' }}>
      {categories.map((c) => (
        <CompanyCategoryBadgeChip key={c.id} sign={c.sign} color={c.color} title={c.title} />
      ))}
    </span>
  )
}
