'use client'

import { CalendarOutlined, PlusOutlined, ReadOutlined } from '@ant-design/icons'
import { Button, Card, Col, DatePicker, Empty, Input, message,Row, Segmented, Select, Space, Spin, Tag, Typography } from 'antd'
import type { Dayjs } from 'dayjs'
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'

const { Text, Title } = Typography
const { RangePicker } = DatePicker

export type CaseStudyRow = {
  id: string
  title: string
  excerpt: string
  tags: string[]
  incident_from: string | null
  incident_to: string | null
  release_date: string | null
  status: 'draft' | 'published' | 'trash'
  thumbnail_url: string | null
  read: boolean
}

export const fmtPeriod = (a: string | null, b: string | null) => (!a && !b ? '' : a && b && a !== b ? `${a} to ${b}` : (a ?? b ?? ''))

const STATUS_COLOR = { draft: 'gold', published: 'green', trash: 'default' } as const

/** Case studies under Reference: filter by words, tags and the days the event happened. */
export default function CaseStudiesList() {
  const [rows, setRows] = useState<CaseStudyRow[]>([])
  const [allTags, setAllTags] = useState<string[]>([])
  const [canWrite, setCanWrite] = useState(false)
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [range, setRange] = useState<[Dayjs | null, Dayjs | null] | null>(null)
  const [status, setStatus] = useState<'' | 'draft' | 'trash'>('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const sp = new URLSearchParams()
      if (q.trim()) sp.set('q', q.trim())
      if (tags.length) sp.set('tag', tags.join(','))
      if (range?.[0]) sp.set('from', range[0].format('YYYY-MM-DD'))
      if (range?.[1]) sp.set('to', range[1].format('YYYY-MM-DD'))
      if (status) sp.set('status', status)
      const res = await fetch(`/api/case-studies?${sp}`, { credentials: 'include' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || res.statusText)
      setRows(j.data ?? [])
      setAllTags(j.all_tags ?? [])
      setCanWrite(Boolean(j.can_write))
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not load the case studies')
    } finally {
      setLoading(false)
    }
  }, [q, tags, range, status])

  useEffect(() => {
    const t = setTimeout(() => void load(), 250)
    return () => clearTimeout(t)
  }, [load])

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', marginBottom: 16 }}>
        <Input.Search allowClear placeholder="Search title or text" style={{ width: 260 }} onSearch={setQ} onChange={(e) => !e.target.value && setQ('')} />
        <Select mode="multiple" allowClear placeholder="Tags" style={{ minWidth: 220 }} value={tags} onChange={setTags} options={allTags.map((t) => ({ value: t, label: t }))} maxTagCount="responsive" />
        <RangePicker placeholder={['Event from', 'Event until']} value={range as [Dayjs, Dayjs] | null} onChange={(v) => setRange(v)} allowEmpty={[true, true]} />
        {canWrite ? <Segmented value={status} onChange={(v) => setStatus(v as typeof status)} options={[{ value: '', label: 'Active' }, { value: 'draft', label: 'Drafts' }, { value: 'trash', label: 'Trash' }]} /> : null}
        <div style={{ flex: 1 }} />
        {canWrite ? (
          <Link href="/case-studies/new">
            <Button type="primary" icon={<PlusOutlined />}>New case study</Button>
          </Link>
        ) : null}
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: 40 }}><Spin /></div>
      ) : rows.length === 0 ? (
        <Empty description="No case studies match" />
      ) : (
        <Row gutter={[16, 16]}>
          {rows.map((r) => (
            <Col key={r.id} xs={24} md={12} xl={8}>
              <Link href={`/case-studies/${r.id}`} style={{ display: 'block', height: '100%' }}>
                <Card
                  hoverable
                  variant="borderless"
                  style={{ height: '100%', borderRadius: 14, overflow: 'hidden', boxShadow: '0 1px 3px rgba(16,24,40,0.08)' }}
                  styles={{ body: { padding: 16 } }}
                  cover={
                    r.thumbnail_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={r.thumbnail_url} alt="" style={{ height: 160, width: '100%', objectFit: 'cover' }} />
                    ) : (
                      <div style={{ height: 160, background: 'linear-gradient(135deg,#4f5bd522,#0e9f6e22)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#4f5bd5', fontSize: 40 }}>
                        <ReadOutlined />
                      </div>
                    )
                  }
                >
                  <Space orientation="vertical" size={8} style={{ width: '100%' }}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                      <Title level={5} style={{ margin: 0, flex: 1 }}>{r.title}</Title>
                      {canWrite && r.status !== 'published' ? <Tag color={STATUS_COLOR[r.status]}>{r.status}</Tag> : null}
                      {!r.read && r.status === 'published' ? <Tag color="blue">New</Tag> : null}
                    </div>
                    {fmtPeriod(r.incident_from, r.incident_to) ? (
                      <Text type="secondary" style={{ fontSize: 12 }}><CalendarOutlined /> Event: {fmtPeriod(r.incident_from, r.incident_to)}</Text>
                    ) : null}
                    <Text type="secondary" style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{r.excerpt}</Text>
                    <div>
                      {r.tags.map((t) => <Tag key={t} style={{ marginBottom: 4 }}>{t}</Tag>)}
                    </div>
                    {r.release_date ? <Text type="secondary" style={{ fontSize: 12 }}>Released {r.release_date}</Text> : null}
                  </Space>
                </Card>
              </Link>
            </Col>
          ))}
        </Row>
      )}
    </div>
  )
}
