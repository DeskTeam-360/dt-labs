'use client'

import { ClockCircleOutlined, StopOutlined } from '@ant-design/icons'
import { Button, Card, Flex, Layout, message, Segmented, Space, Table, Tag, Typography } from 'antd'
import dayjs from 'dayjs'
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'

import AdminMainColumn from '@/components/layout/AdminMainColumn'
import AdminSidebar from '@/components/layout/AdminSidebar'
import StopTimerNoteModal from '@/components/ticket/StopTimerNoteModal'

type Row = { id: string; ticket_id: number; start_time: string; stop_time?: string | null; duration_seconds?: number | null; ticket?: { id: number; title: string } }

const RANGES = [
  { value: 12, label: 'Last 12 hours' },
  { value: 24 * 7, label: 'Last 7 days' },
  { value: 24 * 30, label: 'Last 30 days' },
]

const clock = (s: number) => `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m ${s % 60}s`
const ticketLink = (r: Row) => <Link href={`/tickets/${r.ticket_id}`}>#{r.ticket_id} {r.ticket?.title ?? ''}</Link>

/** Your running timers and the time you tracked recently, on a page of their own. */
export default function TimersContent({ user }: { user: { id: string; email?: string | null; name?: string | null; role?: string | null } }) {
  const [collapsed, setCollapsed] = useState(false)
  const [hours, setHours] = useState(12)
  const [active, setActive] = useState<Row[]>([])
  const [recent, setRecent] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [now, setNow] = useState(() => Date.now())
  const [stopping, setStopping] = useState<Row | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const get = useCallback(async (query: string): Promise<Row[]> => {
    const r = await fetch(`/api/users/time-tracker?user_id=${user.id}&${query}`, { credentials: 'include' })
    if (!r.ok) throw new Error('Could not load the timers')
    const j = await r.json()
    return Array.isArray(j) ? j : []
  }, [user.id])

  useEffect(() => {
    let cancelled = false
    const start = encodeURIComponent(new Date(Date.now() - hours * 3600000).toISOString())
    const end = encodeURIComponent(new Date(Date.now() + 60000).toISOString())
    Promise.all([get('active_only=1'), get(`filter=custom&start=${start}&end=${end}&limit=100`)])
      .then(([a, b]) => {
        if (cancelled) return
        setActive(a)
        setRecent(b)
      })
      .catch((e: Error) => message.error(e.message))
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [get, hours, reloadKey])

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [])

  const stop = async (note: string) => {
    if (!stopping) return
    const res = await fetch(`/api/tickets/${stopping.ticket_id}/time-tracker`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'stop', session_id: stopping.id, note }) })
    if (!res.ok) {
      const err = ((await res.json().catch(() => ({}))) as { error?: string }).error || 'Failed to stop the timer'
      message.error(err)
      throw new Error(err)
    }
    setStopping(null)
    message.success('Time tracker stopped')
    setReloadKey((k) => k + 1)
  }

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <AdminSidebar user={{ ...user, role: user.role ?? undefined }} collapsed={collapsed} onCollapse={setCollapsed} />
      <AdminMainColumn collapsed={collapsed} user={user}>
        <Layout.Content style={{ padding: 24, width: '100%' }}>
          <Typography.Title level={2} style={{ marginTop: 0 }}>Timers</Typography.Title>
          <Space orientation="vertical" size={16} style={{ width: '100%' }}>
            <Card title={<Space><ClockCircleOutlined />Active timers</Space>}>
              {active.length === 0 ? (
                <Typography.Text type="secondary">No active time tracker. Start one from a ticket detail page.</Typography.Text>
              ) : (
                <Flex vertical gap={12}>
                  {active.map((r) => (
                    <Flex key={r.id} justify="space-between" align="center" gap={16} wrap>
                      {ticketLink(r)}
                      <Space size={16}>
                        <Typography.Text strong style={{ fontSize: 18, fontVariantNumeric: 'tabular-nums' }}>{clock(Math.max(0, Math.floor((now - new Date(r.start_time).getTime()) / 1000)))}</Typography.Text>
                        <Button danger type="primary" icon={<StopOutlined />} onClick={() => setStopping(r)}>Stop</Button>
                      </Space>
                    </Flex>
                  ))}
                </Flex>
              )}
            </Card>
            <Card title={<Space><ClockCircleOutlined />Recent Activities</Space>} extra={<Segmented value={hours} onChange={(v) => setHours(Number(v))} options={RANGES} />}>
              <Table<Row>
                rowKey="id"
                size="small"
                loading={loading}
                dataSource={recent}
                scroll={{ x: 'max-content' }}
                pagination={{ pageSize: 20, hideOnSinglePage: true }}
                locale={{ emptyText: 'No time tracked in this period' }}
                columns={[
                  { title: 'Ticket', render: (_: unknown, r) => ticketLink(r) },
                  { title: 'Started', dataIndex: 'start_time', render: (v: string) => dayjs(v).format('MMM D, YYYY HH:mm') },
                  { title: 'Time', align: 'right', render: (_: unknown, r) => (r.stop_time ? (r.duration_seconds != null ? clock(r.duration_seconds) : '-') : <Tag color="green" style={{ margin: 0 }}>Running</Tag>) },
                ]}
              />
            </Card>
          </Space>
        </Layout.Content>
      </AdminMainColumn>
      <StopTimerNoteModal open={!!stopping} context={stopping ? `#${stopping.ticket_id} ${stopping.ticket?.title ?? ''}`.trim() : null} onCancel={() => setStopping(null)} onSubmit={stop} />
    </Layout>
  )
}
