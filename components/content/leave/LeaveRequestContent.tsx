'use client'

import { Alert, Button, Card, Input, Layout, message, Modal, Segmented, Space, Table, Tag, Typography } from 'antd'
import dayjs from 'dayjs'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'

import AdminMainColumn from '@/components/layout/AdminMainColumn'
import AdminSidebar from '@/components/layout/AdminSidebar'
import { leaveLabel } from '@/lib/leave-types'

const { Content } = Layout
const { Title, Text } = Typography

type Overlap = { user_id: string; name: string; from: string; to: string; pending?: boolean }
type LeaveRow = {
  id: string
  user_id: string
  requester: string
  leave_type: string
  start_date: string
  end_date: string
  reason: string
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'
  decided_by: string | null
  decision_note: string | null
  can_decide: boolean
}

const STATUS_COLOR = { pending: 'gold', approved: 'green', rejected: 'red', cancelled: 'default' } as const
const day = (d: string) => dayjs(d).format('ddd, MMM D, YYYY')
const fmtRange = (a: string, b: string) => (a === b ? day(a) : `${day(a)} to ${day(b)}`)

/** Leave requests for administrators and operations (HR): decide the waiting ones. Leave is asked and entered from the Calendar. */
export default function LeaveRequestContent({ user }: { user: { id: string; email?: string | null; name?: string | null; role?: string | null } }) {
  const [collapsed, setCollapsed] = useState(false)
  return (
    <Layout style={{ minHeight: '100vh' }}>
      <AdminSidebar user={{ ...user, role: user.role ?? undefined }} collapsed={collapsed} onCollapse={setCollapsed} />
      <AdminMainColumn collapsed={collapsed} user={user}>
        <Content style={{ padding: 24, width: '100%' }}>
          <Title level={2} style={{ marginTop: 0, marginBottom: 4 }}>Leave requests</Title>
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            Leave is asked and entered from the <Link href="/calendar">Calendar</Link>. Waiting requests are decided here.
          </Text>
          <LeaveRequestsPanel manager />
        </Content>
      </AdminMainColumn>
    </Layout>
  )
}

/** The requests themselves: administrators and HR see everyone's and decide; other team members see their own and can cancel a waiting one. */
export function LeaveRequestsPanel({ manager }: { manager: boolean }) {
  const params = useSearchParams()
  const [rows, setRows] = useState<LeaveRow[]>([])
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<'pending' | 'all'>('pending')
  const [decision, setDecision] = useState<{ row: LeaveRow; action: 'approve' | 'reject' } | null>(null)
  const [note, setNote] = useState('')
  const [deciding, setDeciding] = useState(false)
  const [overlaps, setOverlaps] = useState<Overlap[]>([])
  const [reloadKey, setReloadKey] = useState(0)
  const [opened, setOpened] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch(manager ? '/api/leave-requests' : '/api/leave-requests?mine=1', { credentials: 'include' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Could not load')
        if (!cancelled) setRows(j.data ?? [])
      })
      .catch((e: Error) => message.error(e.message))
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [manager, reloadKey])

  const openDecision = useCallback((row: LeaveRow, action: 'approve' | 'reject') => {
    setDecision({ row, action })
    setNote('')
    setOverlaps([])
    fetch(`/api/leave-requests/overlap?from=${row.start_date}&to=${row.end_date}&for_user=${row.user_id}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: Overlap[] }) => setOverlaps(j.data ?? []))
      .catch(() => undefined)
  }, [])

  // The button in the email or the calendar opens the request here (?request=<id>&action=approve|reject).
  const wantedId = params.get('request')
  const wantedAction = params.get('action') === 'reject' ? 'reject' : 'approve'
  useEffect(() => {
    if (!wantedId || opened || rows.length === 0) return
    const row = rows.find((r) => r.id === wantedId)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpened(true)
    if (!row) return void message.info('That request was not found.')
    if (!row.can_decide) return void message.info(row.status === 'pending' ? 'You cannot decide your own request.' : `This request was already ${row.status}.`)
    openDecision(row, wantedAction)
  }, [wantedId, wantedAction, opened, rows, openDecision])

  const decide = async () => {
    if (!decision) return
    if (decision.action === 'reject' && !note.trim()) return void message.warning('Give a short reason for the rejection')
    setDeciding(true)
    const res = await fetch(`/api/leave-requests/${decision.row.id}`, { method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: decision.action, note }) })
    const j = await res.json().catch(() => ({}))
    setDeciding(false)
    if (!res.ok) return void message.error(j.error || 'Could not save')
    message.success(decision.action === 'approve' ? 'Approved. It is now in the calendar and team availability.' : 'Rejected')
    setDecision(null)
    setReloadKey((k) => k + 1)
  }

  const cancel = async (id: string) => {
    const res = await fetch(`/api/leave-requests/${id}`, { method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'cancel' }) })
    if (!res.ok) return void message.error(((await res.json().catch(() => ({}))) as { error?: string }).error || 'Could not cancel')
    setReloadKey((k) => k + 1)
  }

  const waiting = rows.filter((r) => r.status === 'pending')
  const shown = view === 'pending' ? waiting : rows

  return (
    <>
          <Segmented
            style={{ marginBottom: 16 }}
            value={view}
            onChange={(v) => setView(v as 'pending' | 'all')}
            options={[{ value: 'pending', label: `${manager ? 'To decide' : 'Waiting'} (${waiting.length})` }, { value: 'all', label: 'History' }]}
          />
          <Card variant="borderless" style={{ borderRadius: 14 }} styles={{ body: { padding: 0 } }}>
            <Table
              rowKey="id"
              loading={loading}
              dataSource={shown}
              scroll={{ x: 'max-content' }}
              pagination={{ pageSize: 15, hideOnSinglePage: true }}
              locale={{ emptyText: view === 'pending' ? 'Nothing is waiting' : 'No requests yet' }}
              columns={[
                { title: 'Person', dataIndex: 'requester' },
                { title: 'Type', dataIndex: 'leave_type', render: (v: string) => leaveLabel(v) },
                { title: 'Days', render: (_: unknown, r: LeaveRow) => fmtRange(r.start_date, r.end_date) },
                { title: 'Notes / reason', dataIndex: 'reason', width: 320, render: (v: string) => <div style={{ whiteSpace: 'pre-wrap' }}>{v}</div> },
                {
                  title: 'Status',
                  render: (_: unknown, r: LeaveRow) => (
                    <Space orientation="vertical" size={0}>
                      <Tag color={STATUS_COLOR[r.status]}>{r.status.charAt(0).toUpperCase() + r.status.slice(1)}</Tag>
                      {r.decided_by ? <Text type="secondary" style={{ fontSize: 12 }}>by {r.decided_by}</Text> : null}
                      {r.decision_note ? <Text type="secondary" style={{ fontSize: 12 }}>{r.decision_note}</Text> : null}
                    </Space>
                  ),
                },
                {
                  title: '',
                  render: (_: unknown, r: LeaveRow) =>
                    !manager ? (
                      r.status === 'pending' ? <Button size="small" onClick={() => void cancel(r.id)}>Cancel</Button> : null
                    ) : r.can_decide ? (
                      <Space>
                        <Button size="small" type="primary" onClick={() => openDecision(r, 'approve')}>Approve</Button>
                        <Button size="small" danger onClick={() => openDecision(r, 'reject')}>Reject</Button>
                      </Space>
                    ) : null,
                },
              ]}
            />
          </Card>

          <Modal
            title={decision ? `${decision.action === 'approve' ? 'Approve' : 'Reject'} ${leaveLabel(decision.row.leave_type)} of ${decision.row.requester}` : ''}
            open={decision !== null}
            onCancel={() => setDecision(null)}
            okText={decision?.action === 'approve' ? 'Approve' : 'Reject'}
            okButtonProps={{ danger: decision?.action === 'reject', loading: deciding }}
            onOk={() => void decide()}
            destroyOnHidden
          >
            {decision ? (
              <Space orientation="vertical" size={12} style={{ width: '100%' }}>
                <b>{fmtRange(decision.row.start_date, decision.row.end_date)}</b>
                {decision.row.reason ? <div style={{ whiteSpace: 'pre-wrap' }}>{decision.row.reason}</div> : null}
                {overlaps.length > 0 ? (
                  <Alert
                    type="warning"
                    showIcon
                    title="Others are off in these days"
                    description={<ul style={{ margin: 0, paddingLeft: 18 }}>{overlaps.map((o, i) => <li key={i}>{o.name}: {fmtRange(o.from, o.to)}{o.pending ? ' (waiting)' : ''}</li>)}</ul>}
                  />
                ) : null}
                <Input.TextArea rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={decision.action === 'reject' ? 'Why is it rejected? (required)' : 'Note (optional)'} />
              </Space>
            ) : null}
          </Modal>
    </>
  )
}
