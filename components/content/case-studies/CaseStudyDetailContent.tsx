'use client'

import { ArrowLeftOutlined, CalendarOutlined, EditOutlined } from '@ant-design/icons'
import { Button, Card, Layout, message,Space, Spin, Table, Tabs, Tag, Typography } from 'antd'
import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'

import AdminMainColumn from '@/components/layout/AdminMainColumn'
import AdminSidebar from '@/components/layout/AdminSidebar'
import { sanitizeRichHtml } from '@/lib/sanitize-rich-html'

import { fmtPeriod } from './CaseStudiesList'

const { Content } = Layout
const { Title, Text } = Typography

type Detail = {
  id: string
  title: string
  content: string
  tags: string[]
  incident_from: string | null
  incident_to: string | null
  release_date: string | null
  status: 'draft' | 'published' | 'trash'
  thumbnail_url: string | null
  author: string | null
  via: string | null
  can_write: boolean
}
type Readers = {
  readers: { user_id: string; name: string; role: string | null; first_read_at: string; last_read_at: string; read_count: number }[]
  not_read: { user_id: string; name: string; role: string | null }[]
  total_staff: number
}

const fmtTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' })

export default function CaseStudyDetailContent({ id, user }: { id: string; user: { id: string; email?: string | null; name?: string | null; role?: string | null } }) {
  const [collapsed, setCollapsed] = useState(false)
  const [data, setData] = useState<Detail | null>(null)
  const [loading, setLoading] = useState(true)
  const [readers, setReaders] = useState<Readers | null>(null)

  useEffect(() => {
    let live = true
    ;(async () => {
      try {
        const res = await fetch(`/api/case-studies/${id}`, { credentials: 'include' })
        const j = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(j.error || 'Case study not found')
        if (!live) return
        setData(j)
        // Opening it counts as reading it (drafts and trash do not count).
        if (j.status === 'published') void fetch(`/api/case-studies/${id}/read`, { method: 'POST', credentials: 'include' }).then(() => (j.can_write ? loadReaders() : undefined))
        else if (j.can_write) void loadReaders()
      } catch (e) {
        message.error(e instanceof Error ? e.message : 'Could not load')
      } finally {
        if (live) setLoading(false)
      }
    })()
    async function loadReaders() {
      const r = await fetch(`/api/case-studies/${id}/readers`, { credentials: 'include' })
      if (r.ok && live) setReaders(await r.json())
    }
    return () => {
      live = false
    }
  }, [id])

  const html = useMemo(() => sanitizeRichHtml(data?.content ?? ''), [data?.content])

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <AdminSidebar user={{ ...user, role: user.role ?? undefined }} collapsed={collapsed} onCollapse={setCollapsed} />
      <AdminMainColumn collapsed={collapsed} user={user}>
        <Content style={{ padding: 24, width: '100%' }}>
          <div style={{ maxWidth: 900, margin: '0 auto' }}>
            <Space style={{ marginBottom: 16, width: '100%', justifyContent: 'space-between' }}>
              <Link href="/reference?tab=case-studies"><Button icon={<ArrowLeftOutlined />}>Case studies</Button></Link>
              {data?.can_write ? <Link href={`/case-studies/${id}/edit`}><Button icon={<EditOutlined />}>Edit</Button></Link> : null}
            </Space>
            {loading ? (
              <div style={{ textAlign: 'center', padding: 60 }}><Spin /></div>
            ) : !data ? (
              <Card>This case study was not found, or it is not released yet.</Card>
            ) : (
              <Card variant="borderless" style={{ borderRadius: 14 }} styles={{ body: { padding: 28 } }}>
                {data.thumbnail_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={data.thumbnail_url} alt="" style={{ width: '100%', maxHeight: 340, objectFit: 'cover', borderRadius: 10, marginBottom: 20 }} />
                ) : null}
                <Space size={8} style={{ marginBottom: 8 }}>
                  {data.status !== 'published' ? <Tag color={data.status === 'draft' ? 'gold' : 'default'}>{data.status}</Tag> : null}
                  {data.tags.map((t) => <Tag key={t}>{t}</Tag>)}
                </Space>
                <Title level={2} style={{ marginTop: 0 }}>{data.title}</Title>
                <Space size={16} wrap style={{ marginBottom: 20 }}>
                  {fmtPeriod(data.incident_from, data.incident_to) ? <Text type="secondary"><CalendarOutlined /> Event: {fmtPeriod(data.incident_from, data.incident_to)}</Text> : null}
                  {data.release_date ? <Text type="secondary">Released {data.release_date}</Text> : null}
                  {data.author ? <Text type="secondary">By {data.author}{data.via ? ` · via ${data.via}` : ''}</Text> : null}
                </Space>
                <div className="ql-editor" style={{ padding: 0 }} dangerouslySetInnerHTML={{ __html: html }} />
              </Card>
            )}

            {data?.can_write && readers ? (
              <Card style={{ marginTop: 16, borderRadius: 14 }} title={`Readers (${readers.readers.length} of ${readers.total_staff} staff)`}>
                <Tabs
                  items={[
                    {
                      key: 'read',
                      label: `Read (${readers.readers.length})`,
                      children: (
                        <Table
                          size="small"
                          rowKey="user_id"
                          pagination={{ pageSize: 10, hideOnSinglePage: true }}
                          dataSource={readers.readers}
                          locale={{ emptyText: 'Nobody has opened it yet' }}
                          columns={[
                            { title: 'Name', dataIndex: 'name' },
                            { title: 'First opened', render: (_: unknown, r: Readers['readers'][number]) => fmtTime(r.first_read_at) },
                            { title: 'Last opened', render: (_: unknown, r: Readers['readers'][number]) => fmtTime(r.last_read_at) },
                            { title: 'Times', dataIndex: 'read_count', width: 80 },
                          ]}
                        />
                      ),
                    },
                    {
                      key: 'unread',
                      label: `Not read (${readers.not_read.length})`,
                      children: (
                        <Table
                          size="small"
                          rowKey="user_id"
                          pagination={{ pageSize: 10, hideOnSinglePage: true }}
                          dataSource={readers.not_read}
                          locale={{ emptyText: 'Everyone has read it' }}
                          columns={[{ title: 'Name', dataIndex: 'name' }, { title: 'Role', dataIndex: 'role', render: (v: string | null) => v ?? '' }]}
                        />
                      ),
                    },
                  ]}
                />
              </Card>
            ) : null}
          </div>
        </Content>
      </AdminMainColumn>
    </Layout>
  )
}
