'use client'

import { Select } from 'antd'
import { useEffect, useState } from 'react'

import { CompanyCategoryBadgeChip } from '@/components/common/CompanyCategoryBadges'

type Row = { id: string; title: string; special_sign: string; color: string }

/** Pick the categories of a company (any number). Works as a Form.Item control: value is the list of category ids. */
export default function CompanyCategorySelect({ value, onChange, disabled, placeholder, style }: { value?: string[]; onChange?: (v: string[]) => void; disabled?: boolean; placeholder?: string; style?: React.CSSProperties }) {
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch('/api/company-categories', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: Row[] }) => setRows(j.data ?? []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false))
  }, [])

  return (
    <Select
      mode="multiple"
      allowClear
      showSearch
      optionFilterProp="label"
      loading={loading}
      disabled={disabled}
      value={value}
      onChange={onChange}
      style={{ width: '100%', ...style }}
      popupMatchSelectWidth={false}
      maxTagCount="responsive"
      placeholder={rows.length === 0 && !loading ? 'No categories yet (add them in Settings)' : (placeholder ?? 'No category')}
      options={rows.map((r) => ({
        value: r.id,
        label: r.title,
        sign: r.special_sign,
        color: r.color,
      }))}
      optionRender={(o) => (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>
          <CompanyCategoryBadgeChip sign={String(o.data.sign)} color={String(o.data.color)} />
          {String(o.data.label)}
        </span>
      )}
      tagRender={(p) => {
        const r = rows.find((x) => x.id === p.value)
        return (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, margin: '2px 4px 2px 0', padding: '0 6px', border: '1px solid #d9d9d9', borderRadius: 4, fontSize: 12 }}>
            {r ? <CompanyCategoryBadgeChip sign={r.special_sign} color={r.color} /> : null}
            {r?.title ?? String(p.label)}
            {p.closable ? (
              <span role="button" aria-label="Remove" style={{ cursor: 'pointer', marginLeft: 2 }} onMouseDown={(e) => e.preventDefault()} onClick={p.onClose}>
                ×
              </span>
            ) : null}
          </span>
        )
      }}
    />
  )
}
