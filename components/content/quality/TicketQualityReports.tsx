'use client'

import { PlusOutlined } from '@ant-design/icons'
import { Button, Empty, List, message, Popconfirm, Space, Spin, Tag, Typography } from 'antd'
import { useCallback, useEffect, useState } from 'react'

import QualityReportForm, { categoryLabel, severityColor } from './QualityReportForm'

const { Text } = Typography

type Row = { id: string; person: string; severity: number; category: string; reason: string; incident_date: string; status: string; created_by: string | null; cancel_reason: string | null; cancelled_by: string | null; can_cancel: boolean }

/** The quality records of one ticket, and a button to write one (administrators and managers; only for people who logged time here). */
export default function TicketQualityReports({ ticketId }: { ticketId: number }) {
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch(`/api/quality-reports?ticket_id=${ticketId}`, { credentials: 'include' })
    if (res.ok) setRows((await res.json()).data ?? [])
    setLoading(false)
  }, [ticketId])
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

  return (
    <div>
      <Space style={{ marginBottom: 12, width: '100%', justifyContent: 'space-between' }}>
        <Text type="secondary">Mistakes on this ticket, for people who logged time on it. Records are never deleted, only cancelled.</Text>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)}>Write a record</Button>
      </Space>
      {loading ? (
        <Spin />
      ) : rows.length === 0 ? (
        <Empty description="No quality records on this ticket" />
      ) : (
        <List
          dataSource={rows}
          renderItem={(r) => (
            <List.Item
              actions={
                r.can_cancel
                  ? [
                      <CancelButton key="c" onConfirm={(reason) => cancel(r.id, reason)} />,
                    ]
                  : []
              }
            >
              <List.Item.Meta
                title={
                  <Space wrap>
                    <Tag color={severityColor(r.severity)}>{r.severity}</Tag>
                    <Tag>{categoryLabel(r.category)}</Tag>
                    <span style={r.status === 'cancelled' ? { textDecoration: 'line-through' } : undefined}>{r.person}</span>
                    <Text type="secondary" style={{ fontSize: 12 }}>happened {r.incident_date}{r.created_by ? ` · written by ${r.created_by}` : ''}</Text>
                    {r.status === 'cancelled' ? <Tag>Cancelled</Tag> : null}
                  </Space>
                }
                description={
                  <div style={{ whiteSpace: 'pre-wrap' }}>
                    {r.reason}
                    {r.status === 'cancelled' ? <div style={{ marginTop: 4, color: '#8c8c8c' }}>Cancelled by {r.cancelled_by}: {r.cancel_reason}</div> : null}
                  </div>
                }
              />
            </List.Item>
          )}
        />
      )}
      <QualityReportForm open={open} ticketId={ticketId} onClose={() => setOpen(false)} onSaved={() => void load()} />
    </div>
  )
}

/** Cancel with a reason: asks for it in a small popover. */
export function CancelButton({ onConfirm }: { onConfirm: (reason: string) => void | Promise<void> }) {
  const [reason, setReason] = useState('')
  return (
    <Popconfirm
      title="Cancel this record?"
      description={
        <div style={{ width: 260 }}>
          <div style={{ marginBottom: 6 }}>It stays in the list as cancelled. Say why:</div>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={2000} style={{ width: '100%' }} />
        </div>
      }
      okText="Cancel record"
      cancelText="Keep"
      okButtonProps={{ danger: true, disabled: reason.trim().length < 3 }}
      onConfirm={async () => {
        await onConfirm(reason.trim())
        setReason('')
      }}
    >
      <Button size="small" danger>Cancel</Button>
    </Popconfirm>
  )
}
