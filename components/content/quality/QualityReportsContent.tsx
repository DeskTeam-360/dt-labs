'use client'

import { PlusOutlined } from '@ant-design/icons'
import { Button, Card, DatePicker, Layout, message, Segmented, Select, Space, Table, Tabs, Tag, Typography } from 'antd'
import type { Dayjs } from 'dayjs'
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'

import AdminMainColumn from '@/components/layout/AdminMainColumn'
import AdminSidebar from '@/components/layout/AdminSidebar'

import QualityReportForm, { categoryLabel, QUALITY_CATEGORY_OPTIONS, severityColor, severityText } from './QualityReportForm'
import { CancelButton } from './TicketQualityReports'

const { Content } = Layout
const { Title, Text } = Typography
const { RangePicker } = DatePicker

type Row = { id: string; user_id: string; person: string; ticket_id: number | null; ticket_title: string | null; severity: number; category: string; reason: string; incident_date: string; status: string; created_by: string | null; cancelled_by: string | null; cancel_reason: string | null; can_cancel: boolean }
type Summary = { user_id: string; name: string; count: number; average: number; max: number; last_date: string; last_30_days: number; by_category: Record<string, number> }

export default function QualityReportsContent({ user }: { user: { id: string; email?: string | null; name?: string | null; role?: string | null } }) {
  const [collapsed, setCollapsed] = useState(false)
  const [rows, setRows] = useState<Row[]>([])
  const [summary, setSummary] = useState<Summary[]>([])
  const [canWriteStandalone, setCanWriteStandalone] = useState(false)
  const [loading, setLoading] = useState(true)
  const [person, setPerson] = useState<string | undefined>()
  const [range, setRange] = useState<[Dayjs | null, Dayjs | null] | null>(null)
  const [category, setCategory] = useState<string | undefined>()
  const [status, setStatus] = useState<'' | 'active' | 'cancelled'>('')
  const [open, setOpen] = useState(false)

  const load = useCallback(async () => {
    try {
      const sp = new URLSearchParams()
      if (person) sp.set('user_id', person)
      if (range?.[0]) sp.set('from', range[0].format('YYYY-MM-DD'))
      if (range?.[1]) sp.set('to', range[1].format('YYYY-MM-DD'))
      if (status) sp.set('status', status)
      if (category) sp.set('category', category)
      const res = await fetch(`/api/quality-reports?${sp}`, { credentials: 'include' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || res.statusText)
      setRows(j.data ?? [])
      setSummary(j.summary ?? [])
      setCanWriteStandalone(Boolean(j.can_write_standalone))
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not load')
    } finally {
      setLoading(false)
    }
  }, [person, range, status, category])
  useEffect(() => {
    void load()
  }, [load])

  const cancel = async (id: string, reason: string) => {
    const res = await fetch(`/api/quality-reports/${id}`, { method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) return void message.error(j.error || 'Could not cancel')
    message.success('Record cancelled')
    void load()
  }

  const people = [...new Map(rows.map((r) => [r.user_id, r.person])).entries()].map(([value, label]) => ({ value, label }))
  const sevTag = (n: number) => <Tag color={severityColor(n)}>{n} · {severityText(n)}</Tag>

  const filters = (
    <Space wrap style={{ marginBottom: 16 }}>
      <Select allowClear showSearch optionFilterProp="label" placeholder="Person" style={{ width: 220 }} value={person} onChange={setPerson} options={people} />
      <RangePicker placeholder={['Happened from', 'until']} value={range as [Dayjs, Dayjs] | null} onChange={(v) => setRange(v)} allowEmpty={[true, true]} />
      <Select allowClear placeholder="Kind" style={{ width: 160 }} value={category} onChange={setCategory} options={QUALITY_CATEGORY_OPTIONS} />
      <Segmented value={status} onChange={(v) => setStatus(v as typeof status)} options={[{ value: '', label: 'All' }, { value: 'active', label: 'Active' }, { value: 'cancelled', label: 'Cancelled' }]} />
    </Space>
  )

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <AdminSidebar user={{ ...user, role: user.role ?? undefined }} collapsed={collapsed} onCollapse={setCollapsed} />
      <AdminMainColumn collapsed={collapsed} user={user}>
        <Content style={{ padding: 24, width: '100%' }}>
          <Space style={{ width: '100%', justifyContent: 'space-between', marginBottom: 8 }}>
            <Title level={2} style={{ margin: 0 }}>Quality reports</Title>
            {canWriteStandalone ? <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)}>New record</Button> : null}
          </Space>
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            Mistakes rated 1 (light) to 9 (heavy). Records on a ticket are written from the ticket&apos;s Quality tab; records without a ticket are written here by an administrator. Nothing is deleted, only cancelled.
          </Text>
          {filters}
          <Tabs
            items={[
              {
                key: 'recap',
                label: 'Recap',
                children: (
                  <Card variant="borderless" style={{ borderRadius: 14 }}>
                    <Table
                      rowKey="user_id"
                      loading={loading}
                      dataSource={summary}
                      pagination={{ pageSize: 20, hideOnSinglePage: true }}
                      locale={{ emptyText: 'No active records for this filter' }}
                      onRow={(r) => ({ onClick: () => setPerson(r.user_id), style: { cursor: 'pointer' } })}
                      columns={[
                        { title: 'Person', dataIndex: 'name' },
                        { title: 'Mistakes', dataIndex: 'count', sorter: (a: Summary, b: Summary) => a.count - b.count, width: 110 },
                        { title: 'Average', dataIndex: 'average', width: 110, render: (v: number) => <Tag color={severityColor(Math.round(v))}>{v}</Tag> },
                        { title: 'Heaviest', dataIndex: 'max', width: 110, render: (v: number) => sevTag(v) },
                        { title: 'Kinds', render: (_: unknown, r: Summary) => Object.entries(r.by_category).map(([k, n]) => <Tag key={k}>{categoryLabel(k)} {n}</Tag>) },
                        { title: 'Last 30 days', dataIndex: 'last_30_days', width: 130 },
                        { title: 'Last mistake', dataIndex: 'last_date', width: 130 },
                      ]}
                    />
                  </Card>
                ),
              },
              {
                key: 'all',
                label: `All records (${rows.length})`,
                children: (
                  <Card variant="borderless" style={{ borderRadius: 14 }}>
                    <Table
                      rowKey="id"
                      loading={loading}
                      dataSource={rows}
                      pagination={{ pageSize: 20, hideOnSinglePage: true }}
                      locale={{ emptyText: 'No records' }}
                      columns={[
                        { title: 'Happened', dataIndex: 'incident_date', width: 120 },
                        { title: 'Person', dataIndex: 'person', width: 180, render: (v: string, r: Row) => <span style={r.status === 'cancelled' ? { textDecoration: 'line-through' } : undefined}>{v}</span> },
                        { title: 'Kind', dataIndex: 'category', width: 130, render: (v: string) => categoryLabel(v) },
                        { title: 'Severity', dataIndex: 'severity', width: 130, render: (v: number) => sevTag(v) },
                        {
                          title: 'Reason',
                          render: (_: unknown, r: Row) => (
                            <div style={{ whiteSpace: 'pre-wrap' }}>
                              {r.reason}
                              {r.status === 'cancelled' ? <div style={{ color: '#8c8c8c', marginTop: 4 }}>Cancelled by {r.cancelled_by}: {r.cancel_reason}</div> : null}
                            </div>
                          ),
                        },
                        { title: 'Ticket', width: 100, render: (_: unknown, r: Row) => (r.ticket_id ? <Link href={`/tickets/${r.ticket_id}`}>#{r.ticket_id}</Link> : <Text type="secondary">none</Text>) },
                        { title: 'Written by', dataIndex: 'created_by', width: 150, render: (v: string | null) => v ?? '' },
                        { title: 'Status', width: 110, render: (_: unknown, r: Row) => (r.status === 'cancelled' ? <Tag>Cancelled</Tag> : <Tag color="blue">Active</Tag>) },
                        { title: '', width: 90, render: (_: unknown, r: Row) => (r.can_cancel ? <CancelButton onConfirm={(reason) => cancel(r.id, reason)} /> : null) },
                      ]}
                    />
                  </Card>
                ),
              },
            ]}
          />
          <QualityReportForm open={open} onClose={() => setOpen(false)} onSaved={() => void load()} />
        </Content>
      </AdminMainColumn>
    </Layout>
  )
}
