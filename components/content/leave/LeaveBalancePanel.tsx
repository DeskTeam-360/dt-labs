'use client'

import { EditOutlined, PlusOutlined } from '@ant-design/icons'
import { Button, Card, DatePicker, Form, Input, InputNumber, message, Modal, Select, Space, Table, Typography } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useEffect, useState } from 'react'

import { LEAVE_TYPES, leaveLabel } from '@/lib/leave-types'

type Balance = { leave_type: string; label: string; quota: number | null; used: number; remaining: number | null }
type Used = { id: string; leave_type: string; start_date: string; end_date: string; reason: string; days: number }

const day = (d: string) => dayjs(d).format('MMM D, YYYY')

/** A person's leave in a year: what is left per kind, and/or the approved leave that used it. Administrators and HR can set the allowance. */
export default function LeaveBalancePanel({ userId, view = 'both' }: { userId: string; view?: 'balance' | 'history' | 'both' }) {
  const [year, setYear] = useState(dayjs().year())
  const [data, setData] = useState<{ balances: Balance[]; history: Used[]; can_edit: boolean } | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form] = Form.useForm<Record<string, number | null>>()
  const [adding, setAdding] = useState(false)
  const [addForm] = Form.useForm<{ type: string; range: [Dayjs, Dayjs]; reason?: string }>()

  const add = async () => {
    const v = await addForm.validateFields()
    setSaving(true)
    const res = await fetch('/api/leave-requests', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: userId, leave_type: v.type, from: v.range[0].format('YYYY-MM-DD'), to: v.range[1].format('YYYY-MM-DD'), reason: v.reason ?? '' }) })
    setSaving(false)
    if (!res.ok) return void message.error(((await res.json().catch(() => ({}))) as { error?: string }).error || 'Could not save')
    message.success('Leave added')
    setAdding(false)
    // Show the year it was added to.
    setYear(v.range[0].year())
    setReloadKey((k) => k + 1)
  }

  useEffect(() => {
    let cancelled = false
    fetch(`/api/leave-balance?user_id=${userId}&year=${year}`, { credentials: 'include' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Could not load the leave balance')
        if (!cancelled) setData(j)
      })
      .catch((e: Error) => message.error(e.message))
    return () => {
      cancelled = true
    }
  }, [userId, year, reloadKey])

  const edit = () => {
    form.setFieldsValue(Object.fromEntries((data?.balances ?? []).map((b) => [b.leave_type, b.quota])))
    setOpen(true)
  }
  const save = async () => {
    const v = await form.validateFields()
    setSaving(true)
    const quotas = Object.fromEntries((data?.balances ?? []).map((b) => [b.leave_type, v[b.leave_type] ?? null]))
    const res = await fetch('/api/leave-balance', { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: userId, year, quotas }) })
    setSaving(false)
    if (!res.ok) return void message.error(((await res.json().catch(() => ({}))) as { error?: string }).error || 'Could not save')
    message.success('Saved')
    setOpen(false)
    setReloadKey((k) => k + 1)
  }

  const now = dayjs().year()
  return (
    <Space orientation="vertical" size={16} style={{ width: '100%' }}>
      <Space wrap>
        <Select value={year} onChange={setYear} style={{ width: 100 }} options={Array.from({ length: 6 }, (_, i) => now + 1 - i).map((y) => ({ value: y, label: y }))} />
        {data?.can_edit && view !== 'history' ? <Button icon={<EditOutlined />} onClick={edit}>Set allowance</Button> : null}
        {data?.can_edit && view !== 'balance' ? <Button type="primary" icon={<PlusOutlined />} onClick={() => setAdding(true)}>Add leave history</Button> : null}
      </Space>
      {view !== 'history' ? (
        <Card size="small" title="Leave balance">
          <Table<Balance>
            rowKey="leave_type"
            size="small"
            loading={!data}
            pagination={false}
            dataSource={data?.balances ?? []}
            columns={[
              { title: 'Type', dataIndex: 'label' },
              { title: 'Allowance', dataIndex: 'quota', align: 'right', render: (v: number | null) => (v === null ? 'Not set' : `${v} days`) },
              { title: 'Used', dataIndex: 'used', align: 'right', render: (v: number) => `${v} days` },
              { title: 'Left', dataIndex: 'remaining', align: 'right', render: (v: number | null) => (v === null ? '-' : <Typography.Text strong type={v < 0 ? 'danger' : undefined}>{v} days</Typography.Text>) },
            ]}
          />
        </Card>
      ) : null}
      {view !== 'balance' ? (
        <Card size="small" title="Leave history">
          <Table<Used>
            rowKey="id"
            size="small"
            loading={!data}
            dataSource={data?.history ?? []}
            pagination={{ pageSize: 15, hideOnSinglePage: true }}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: 'No approved leave in this year' }}
            columns={[
              { title: 'Type', dataIndex: 'leave_type', render: (v: string) => leaveLabel(v) },
              { title: 'Days', render: (_: unknown, r) => (r.start_date === r.end_date ? day(r.start_date) : `${day(r.start_date)} to ${day(r.end_date)}`) },
              { title: 'Working days', dataIndex: 'days', align: 'right' },
              { title: 'Notes / reason', dataIndex: 'reason' },
            ]}
          />
        </Card>
      ) : null}
      <Modal title="Add leave history" open={adding} onCancel={() => setAdding(false)} onOk={() => void add()} confirmLoading={saving} okText="Add" destroyOnHidden>
        <Form form={addForm} layout="vertical" preserve={false} initialValues={{ type: 'flexible' }}>
          <Form.Item name="type" label="Type" rules={[{ required: true }]}>
            <Select options={LEAVE_TYPES.map((t) => ({ value: t.value, label: t.label }))} />
          </Form.Item>
          <Form.Item name="range" label="Date" rules={[{ required: true, message: 'Choose the date' }]} extra="Past dates are fine. It is saved as approved and shows in the calendar.">
            <DatePicker.RangePicker style={{ width: '100%' }} minDate={dayjs('2020-01-01')} />
          </Form.Item>
          <Form.Item name="reason" label="Notes / reason">
            <Input.TextArea rows={3} maxLength={2000} />
          </Form.Item>
        </Form>
      </Modal>
      <Modal title={`Leave allowance for ${year}`} open={open} onCancel={() => setOpen(false)} onOk={() => void save()} confirmLoading={saving} okText="Save" destroyOnHidden forceRender>
        <Form form={form} layout="vertical">
          {(data?.balances ?? []).map((b) => (
            <Form.Item key={b.leave_type} name={b.leave_type} label={`${b.label} (days)`} extra="Leave empty to use the default for everybody">
              <InputNumber min={0} max={366} precision={0} style={{ width: 160 }} />
            </Form.Item>
          ))}
        </Form>
      </Modal>
    </Space>
  )
}
