'use client'

import { CalendarOutlined, SendOutlined, UserOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Checkbox, Col, DatePicker, Form, Input, Layout, message, Modal, Row, Select, Space, Table, Tabs, Tag, Typography } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useState } from 'react'

import AdminMainColumn from '@/components/layout/AdminMainColumn'
import AdminSidebar from '@/components/layout/AdminSidebar'

const { Content } = Layout
const { Title, Text } = Typography
const { RangePicker } = DatePicker

type Approver = { id: string; name: string; email: string; role: string }
type Overlap = { user_id: string; name: string; from: string; to: string; source: 'calendar' | 'availability' | 'request'; pending?: boolean }
type LeaveRow = {
  id: string
  requester: string
  employee_id: string
  personal_email: string
  start_date: string
  end_date: string
  reason: string
  approver: string
  approved_by: string[]
  waiting_for: string[]
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'
  decided_by: string | null
  decision_note: string | null
  created_at: string
  user_id: string
  mine: boolean
  can_decide: boolean
}
type FormValues = { employee_id: string; full_name: string; personal_email: string; range: [Dayjs, Dayjs]; reason: string; approver_ids: string[]; confirmed: boolean }

const STATUS_COLOR: Record<LeaveRow['status'], string> = { pending: 'gold', approved: 'green', rejected: 'red', cancelled: 'default' }
const fmtRange = (a: string, b: string) => (a === b ? a : `${a} to ${b}`)
const ymd = (d: Dayjs) => d.format('YYYY-MM-DD')

/** Labels as on the old form: bold, with a small red "(Required)". */
const req = (text: string) => (
  <span>
    <b>{text}</b> <i style={{ color: '#b3261e', fontSize: 12, fontWeight: 400 }}>(Required)</i>
  </span>
)

function OverlapList({ items }: { items: Overlap[] }) {
  return (
    <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
      {items.map((o, i) => (
        <li key={i}>
          <b>{o.name}</b>: {o.pending ? 'asked for ' : 'off '}
          {fmtRange(o.from, o.to)}
          {o.pending ? ' (not approved yet)' : ''}
        </li>
      ))}
    </ul>
  )
}

/** Leave requests: ask an administrator or manager for days off, and decide the requests sent to you. */
export default function LeaveRequestContent({ user }: { user: { id: string; email?: string | null; name?: string | null; role?: string | null } }) {
  const params = useSearchParams()
  const [collapsed, setCollapsed] = useState(false)
  const [tab, setTab] = useState<string>(params.get('request') ? 'decide' : 'new')
  const [form] = Form.useForm<FormValues>()
  const range = Form.useWatch('range', form)
  const [approvers, setApprovers] = useState<Approver[]>([])
  const [rows, setRows] = useState<LeaveRow[]>([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [overlaps, setOverlaps] = useState<Overlap[]>([])
  const [decision, setDecision] = useState<{ row: LeaveRow; action: 'approve' | 'reject' } | null>(null)
  const [decisionOverlaps, setDecisionOverlaps] = useState<Overlap[]>([])
  const [note, setNote] = useState('')
  const [deciding, setDeciding] = useState(false)

  const role = (user.role ?? '').toLowerCase()
  const canDecide = ['admin', 'operations', 'manager'].includes(role)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/leave-requests', { credentials: 'include' })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || res.statusText)
      setRows(j.data ?? [])
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not load the requests')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    fetch('/api/leave-requests/approvers', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: Approver[] }) => setApprovers(j.data ?? []))
      .catch(() => setApprovers([]))
    form.setFieldsValue({ full_name: user.name ?? '' })
  }, [load, form, user.name])

  // A warning about colleagues who are already off, never a block.
  useEffect(() => {
    if (!range?.[0] || !range?.[1]) {
      setOverlaps([])
      return
    }
    const ctrl = new AbortController()
    fetch(`/api/leave-requests/overlap?from=${ymd(range[0])}&to=${ymd(range[1])}`, { credentials: 'include', signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: Overlap[] }) => setOverlaps(j.data ?? []))
      .catch(() => undefined)
    return () => ctrl.abort()
  }, [range])

  const submit = async () => {
    const v = await form.validateFields()
    setSubmitting(true)
    try {
      const res = await fetch('/api/leave-requests', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employee_id: v.employee_id,
          full_name: v.full_name,
          personal_email: v.personal_email,
          from: ymd(v.range[0]),
          to: ymd(v.range[1]),
          reason: v.reason,
          approver_ids: v.approver_ids,
          confirmed: v.confirmed === true,
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || res.statusText)
      message.success('Request sent. You get an email when it is decided.')
      form.resetFields(['range', 'reason', 'approver_ids', 'confirmed'])
      setOverlaps([])
      void load()
      setTab('mine')
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not send the request')
    } finally {
      setSubmitting(false)
    }
  }

  const act = async (id: string, action: 'approve' | 'reject' | 'cancel', text?: string) => {
    const res = await fetch(`/api/leave-requests/${id}`, { method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, note: text }) })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) {
      message.error(j.error || 'Could not save')
      return false
    }
    if (action === 'approve' && j.status === 'pending') message.success(`Your approval is saved. Waiting for ${(j.waiting_for ?? []).join(', ')}.`)
    else message.success(action === 'approve' ? 'Approved. It is now in the calendar and team availability.' : action === 'reject' ? 'Rejected' : 'Cancelled')
    void load()
    return true
  }

  const openDecision = useCallback((row: LeaveRow, action: 'approve' | 'reject') => {
    setDecision({ row, action })
    setNote('')
    setDecisionOverlaps([])
    fetch(`/api/leave-requests/overlap?from=${row.start_date}&to=${row.end_date}&for_user=${row.user_id}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: Overlap[] }) => setDecisionOverlaps(j.data ?? []))
      .catch(() => undefined)
  }, [])

  // The button in the email opens the request here (?request=<id>&action=approve|reject).
  const wantedId = params.get('request')
  const wantedAction = params.get('action') === 'reject' ? 'reject' : 'approve'
  const [opened, setOpened] = useState(false)
  useEffect(() => {
    if (!wantedId || opened || rows.length === 0) return
    const row = rows.find((r) => r.id === wantedId)
    setOpened(true)
    if (!row) return void message.info('That request was not found, or it was sent to someone else.')
    if (!row.can_decide) return void message.info(row.status === 'pending' ? 'You cannot decide this request.' : `This request was already ${row.status}.`)
    openDecision(row, wantedAction)
  }, [wantedId, wantedAction, opened, rows, openDecision])

  const mine = useMemo(() => rows.filter((r) => r.mine), [rows])
  const toDecide = useMemo(() => rows.filter((r) => !r.mine), [rows])
  const waiting = toDecide.filter((r) => r.status === 'pending').length

  const statusTag = (r: LeaveRow) => <Tag color={STATUS_COLOR[r.status]}>{r.status.charAt(0).toUpperCase() + r.status.slice(1)}</Tag>

  const newTab = (
    <Form form={form} layout="vertical" requiredMark={false} style={{ maxWidth: 860 }} onFinish={() => void submit()} initialValues={{ confirmed: false }}>
      <Space orientation="vertical" size={16} style={{ width: '100%' }}>
      <Card
        variant="borderless"
        style={{ borderRadius: 14, boxShadow: '0 1px 3px rgba(16,24,40,0.08)' }}
        styles={{ header: { borderBottom: '1px solid #f0f0f5' } }}
        title={
          <Space size={12}>
            <span style={{ width: 32, height: 32, borderRadius: 10, background: '#4f5bd51a', color: '#4f5bd5', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><UserOutlined /></span>
            <span>
              <div style={{ fontWeight: 600, lineHeight: 1.2 }}>About you</div>
              <div style={{ fontWeight: 400, fontSize: 12, color: '#667085' }}>Who is asking</div>
            </span>
          </Space>
        }
      >
        <Row gutter={16}>
        <Col xs={24} md={8}>
      <Form.Item name="employee_id" label={req('Employee ID')} rules={[{ required: true, whitespace: true, message: 'Fill in your employee ID' }]}>
        <Input maxLength={50} />
      </Form.Item>
        </Col>
        <Col xs={24} md={8}>
      <Form.Item name="full_name" label={req('Name')} extra="Full name" rules={[{ required: true, whitespace: true, message: 'Fill in your name' }]}>
        <Input maxLength={255} />
      </Form.Item>
        </Col>
        <Col xs={24} md={8}>
      <Form.Item
        name="personal_email"
        label={req('Personal Email Address')}
        rules={[{ required: true, message: 'Fill in your personal email address' }, { type: 'email', message: 'That is not a valid email address' }]}
      >
        <Input maxLength={255} placeholder="name@gmail.com" />
      </Form.Item>
        </Col>
        </Row>
      </Card>
      <Card
        variant="borderless"
        style={{ borderRadius: 14, boxShadow: '0 1px 3px rgba(16,24,40,0.08)' }}
        styles={{ header: { borderBottom: '1px solid #f0f0f5' } }}
        title={
          <Space size={12}>
            <span style={{ width: 32, height: 32, borderRadius: 10, background: '#0e9f6e1a', color: '#0e9f6e', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><CalendarOutlined /></span>
            <span>
              <div style={{ fontWeight: 600, lineHeight: 1.2 }}>Days off</div>
              <div style={{ fontWeight: 400, fontSize: 12, color: '#667085' }}>When and why</div>
            </span>
          </Space>
        }
      >
      <Form.Item name="range" label={req('What days do you request off')} rules={[{ required: true, message: 'Choose the first and the last day' }]} extra="For one day, pick the same day twice.">
        <RangePicker style={{ width: '100%' }} disabledDate={(d) => d.isBefore(dayjs().startOf('day'))} />
      </Form.Item>
      {overlaps.length > 0 ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 24 }}
          title="Other team members are off in these days"
          description={
            <>
              You can still send the request. Check with them first, and your approver will see the same list.
              <OverlapList items={overlaps} />
            </>
          }
        />
      ) : null}
      <Form.Item name="reason" label={req('Reason')} rules={[{ required: true, whitespace: true, message: 'Give a reason' }]} extra="If you have a confidential reason, put it in a Google doc and share it with your TL, PM and HR.">
        <Input.TextArea rows={6} maxLength={5000} showCount />
      </Form.Item>
      </Card>
      <Card
        variant="borderless"
        style={{ borderRadius: 14, boxShadow: '0 1px 3px rgba(16,24,40,0.08)' }}
        styles={{ header: { borderBottom: '1px solid #f0f0f5' } }}
        title={
          <Space size={12}>
            <span style={{ width: 32, height: 32, borderRadius: 10, background: '#d977061a', color: '#d97706', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><SendOutlined /></span>
            <span>
              <div style={{ fontWeight: 600, lineHeight: 1.2 }}>Send it</div>
              <div style={{ fontWeight: 400, fontSize: 12, color: '#667085' }}>Confirm and choose who decides</div>
            </span>
          </Space>
        }
      >
      <Form.Item
        name="confirmed"
        valuePropName="checked"
        label={req('Make sure you already checked the calendar and that no other team member takes the day off at the same time as you.')}
        rules={[{ validator: (_, v) => (v ? Promise.resolve() : Promise.reject(new Error('Tick this to continue'))) }]}
      >
        <Checkbox>Yes, no other team member takes a day off that day</Checkbox>
      </Form.Item>
      <Form.Item name="approver_ids" label={req('Sent to')} rules={[{ required: true, message: 'Choose who to send it to' }]} extra="One or more administrators or managers. Whoever decides first settles the request.">
        <Select
          mode="multiple"
          showSearch
          allowClear
          placeholder="Please pick"
          optionFilterProp="label"
          loading={approvers.length === 0}
          options={approvers.map((a) => ({ value: a.id, label: a.name }))}
          optionRender={(o) => {
            const a = approvers.find((x) => x.id === o.value)
            return (
              <span>
                {o.label} {a ? <Text type="secondary" style={{ fontSize: 12 }}>· {a.role}</Text> : null}
              </span>
            )
          }}
        />
      </Form.Item>
      </Card>
      <Button type="primary" htmlType="submit" loading={submitting} shape="round" size="large" icon={<SendOutlined />}>
        Submit request
      </Button>
      </Space>
    </Form>
  )

  const listColumns = (decide: boolean) => [
    { title: decide ? 'From' : 'Sent to', render: (_: unknown, r: LeaveRow) => (decide ? r.requester : r.approver) },
    { title: 'Days', render: (_: unknown, r: LeaveRow) => fmtRange(r.start_date, r.end_date) },
    { title: 'Reason', dataIndex: 'reason', ellipsis: true },
    {
      title: 'Status',
      width: 320,
      render: (_: unknown, r: LeaveRow) => {
        const progress = r.status === 'pending' && (r.approved_by.length > 0 || r.waiting_for.length > 1)
        return (
          <Space orientation="vertical" size={4} style={{ width: '100%' }}>
            {statusTag(r)}
            {progress ? (
              <div style={{ fontSize: 12, lineHeight: 1.6 }}>
                {r.approved_by.map((n) => (
                  <div key={`a-${n}`} style={{ color: '#17803d' }}>✓ {n} approved</div>
                ))}
                {r.waiting_for.map((n) => (
                  <div key={`w-${n}`} style={{ color: '#8c6d1f' }}>○ Waiting for {n}</div>
                ))}
              </div>
            ) : null}
            {r.decided_by ? <Text type="secondary" style={{ fontSize: 12 }}>{r.status === 'cancelled' ? 'Cancelled' : r.status === 'approved' ? 'Last approval' : 'Decided'} by {r.decided_by}</Text> : null}
            {r.decision_note ? <Text type="secondary" style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>&ldquo;{r.decision_note}&rdquo;</Text> : null}
          </Space>
        )
      },
    },
    {
      title: '',
      width: 190,
      render: (_: unknown, r: LeaveRow) =>
        decide ? (
          r.can_decide ? (
            <Space>
              <Button size="small" type="primary" onClick={() => openDecision(r, 'approve')}>Approve</Button>
              <Button size="small" danger onClick={() => openDecision(r, 'reject')}>Reject</Button>
            </Space>
          ) : null
        ) : r.status === 'pending' ? (
          <Button size="small" onClick={() => Modal.confirm({ title: 'Cancel this request?', okText: 'Cancel request', cancelText: 'Keep', onOk: () => act(r.id, 'cancel') })}>
            Cancel request
          </Button>
        ) : null,
    },
  ]

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <AdminSidebar user={{ ...user, role: user.role ?? undefined }} collapsed={collapsed} onCollapse={setCollapsed} />
      <AdminMainColumn collapsed={collapsed} user={user}>
        <Content style={{ padding: 24, width: '100%' }}>
          <Title level={2} style={{ marginTop: 0 }}>Request leave</Title>
          <Tabs
            activeKey={tab}
            onChange={setTab}
            items={[
              { key: 'new', label: 'New request', children: newTab },
              { key: 'mine', label: `My requests (${mine.length})`, children: <Table rowKey="id" loading={loading} dataSource={mine} columns={listColumns(false)} pagination={{ pageSize: 10, hideOnSinglePage: true }} locale={{ emptyText: 'You have not asked for leave yet' }} /> },
              ...(canDecide
                ? [{ key: 'decide', label: waiting > 0 ? `To decide (${waiting})` : 'To decide', children: <Table rowKey="id" loading={loading} dataSource={toDecide} columns={listColumns(true)} pagination={{ pageSize: 10, hideOnSinglePage: true }} locale={{ emptyText: 'No requests were sent to you' }} /> }]
                : []),
            ]}
          />

          <Modal
            title={decision ? `${decision.action === 'approve' ? 'Approve' : 'Reject'} leave of ${decision.row.requester}` : ''}
            open={decision !== null}
            onCancel={() => setDecision(null)}
            okText={decision?.action === 'approve' ? 'Approve' : 'Reject'}
            okButtonProps={{ danger: decision?.action === 'reject', loading: deciding }}
            onOk={async () => {
              if (!decision) return
              if (decision.action === 'reject' && !note.trim()) return void message.warning('Give a short reason for the rejection')
              setDeciding(true)
              const ok = await act(decision.row.id, decision.action, note)
              setDeciding(false)
              if (ok) setDecision(null)
            }}
            destroyOnHidden
          >
            {decision ? (
              <Space orientation="vertical" size={12} style={{ width: '100%' }}>
                <div>
                  <Text type="secondary">Days</Text>
                  <div><b>{fmtRange(decision.row.start_date, decision.row.end_date)}</b></div>
                </div>
                <div>
                  <Text type="secondary">Employee ID</Text>
                  <div>{decision.row.employee_id}</div>
                </div>
                <div>
                  <Text type="secondary">Reason</Text>
                  <div style={{ whiteSpace: 'pre-wrap' }}>{decision.row.reason}</div>
                </div>
                {decisionOverlaps.length > 0 ? <Alert type="warning" showIcon title="Others are off in these days" description={<OverlapList items={decisionOverlaps} />} /> : null}
                <Input.TextArea rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={decision.action === 'approve' ? 'Note for the person (optional)' : 'Why is it rejected? (required)'} />
                {decision.action === 'approve' ? <Text type="secondary">Approving adds the leave to the team calendar and sets those working days to 0 hours in team availability.</Text> : null}
              </Space>
            ) : null}
          </Modal>
        </Content>
      </AdminMainColumn>
    </Layout>
  )
}
