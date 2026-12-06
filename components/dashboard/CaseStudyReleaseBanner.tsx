'use client'

import { ReadOutlined } from '@ant-design/icons'
import { Alert, Button } from 'antd'
import Link from 'next/link'
import { useEffect, useState } from 'react'

type Item = { id: string; title: string; thumbnail_url: string | null }

/** On the day a case study is released, staff who have not opened it yet see it on the dashboard. It disappears once they open it. */
export default function CaseStudyReleaseBanner() {
  const [items, setItems] = useState<Item[]>([])
  useEffect(() => {
    fetch('/api/case-studies/announcements', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((j: { items?: Item[] }) => setItems(j.items ?? []))
      .catch(() => undefined)
  }, [])
  if (items.length === 0) return null
  return (
    <div style={{ marginBottom: 16, display: 'grid', gap: 8 }}>
      {items.map((i) => (
        <Alert
          key={i.id}
          type="info"
          showIcon
          icon={<ReadOutlined />}
          title={`New case study: ${i.title}`}
          description="Released today. Please read it."
          action={
            <Link href={`/case-studies/${i.id}`}>
              <Button type="primary" size="small">Read it</Button>
            </Link>
          }
        />
      ))}
    </div>
  )
}
