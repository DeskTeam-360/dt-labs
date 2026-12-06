'use client'

import { DatePicker, Form, Input, message, Modal, Select, Slider, Tag } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useEffect, useState } from 'react'

export const QUALITY_CATEGORY_OPTIONS = [
  { value: 'technical', label: 'Technical' },
  { value: 'late', label: 'Late' },
  { value: 'non_technical', label: 'Non-technical' },
  { value: 'other', label: 'Other' },
]
export const categoryLabel = (v: string) => QUALITY_CATEGORY_OPTIONS.find((o) => o.value === v)?.label ?? v
export const severityColor = (n: number) => (n <= 3 ? 'green' : n <= 6 ? 'orange' : 'red')
export const severityText = (n: number) => (n <= 3 ? 'Light' : n <= 6 ? 'Medium' : 'Heavy')

type Person = { id: string; name: string }
type Values = { user_id: string; severity: number; category: string; reason: string; incident_date: Dayjs }

/**
 * Writes a quality record. On a ticket (ticketId given) only people who logged time on it can be chosen; without a ticket
 * (settings page, administrators) any active team member can.
 */
export default function QualityReportForm({ open, ticketId, onClose, onSaved }: { open: boolean; ticketId?: number; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm<Values>()
  const [people, setPeople] = useState<Person[]>([])
  const [saving, setSaving] = useState(false)
  const severity = Form.useWatch('severity', form) ?? 5

  useEffect(() => {
    if (!open) return
    form.resetFields()
    form.setFieldsValue({ category: ticketId ? 'technical' : 'late', severity: 5, incident_date: dayjs() })
    const url = ticketId ? `/api/quality-reports/ticket-users?ticket_id=${ticketId}` : '/api/quality-reports/ticket-users'
    fetch(url, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: Array<{ id: string; name?: string; full_name?: string; email?: string }> }) =>
        setPeople((j.data ?? []).map((u) => ({ id: u.id, name: u.name || u.full_name || u.email || u.id })).sort((a, b) => a.name.localeCompare(b.name)))
      )
      .catch(() => setPeople([]))
  }, [open, ticketId, form])

  const submit = async () => {
    const v = await form.validateFields()
    setSaving(true)
    try {
      const res = await fetch('/api/quality-reports', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: v.user_id, ticket_id: ticketId ?? null, severity: v.severity, category: v.category, reason: v.reason, incident_date: v.incident_date.format('YYYY-MM-DD') }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || res.statusText)
      message.success('Quality record saved')
      onSaved()
      onClose()
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title={ticketId ? `Quality record for ticket #${ticketId}` : 'New quality record'} open={open} onCancel={onClose} onOk={() => void submit()} okText="Save record" confirmLoading={saving} destroyOnHidden>
      <Form form={form} layout="vertical" requiredMark={false}>
        <Form.Item name="user_id" label="Who made the mistake" rules={[{ required: true, message: 'Choose the person' }]} extra={ticketId ? 'Only people who logged time on this ticket.' : undefined}>
          <Select showSearch optionFilterProp="label" placeholder={ticketId && people.length === 0 ? 'Nobody logged time on this ticket' : 'Choose a person'} options={people.map((p) => ({ value: p.id, label: p.name }))} />
        </Form.Item>
        <Form.Item name="category" label="Kind of mistake" rules={[{ required: true }]} extra="Technical: the work itself. Late: deadlines and punctuality. Non-technical: behaviour, communication, process.">
          <Select options={QUALITY_CATEGORY_OPTIONS} />
        </Form.Item>
        <Form.Item name="severity" label={<span>How heavy <Tag color={severityColor(severity)} style={{ marginLeft: 8 }}>{severity} · {severityText(severity)}</Tag></span>} extra="1 is light, 9 is heavy.">
          <Slider min={1} max={9} marks={{ 1: 'Light', 5: 'Medium', 9: 'Heavy' }} />
        </Form.Item>
        <Form.Item name="incident_date" label="Day it happened" rules={[{ required: true, message: 'Choose the day' }]} extra="It can be earlier than today, up to a year back.">
          <DatePicker disabledDate={(d) => d.isAfter(dayjs(), 'day') || d.isBefore(dayjs().subtract(365, 'day'), 'day')} />
        </Form.Item>
        <Form.Item name="reason" label="Reason" rules={[{ required: true, whitespace: true, min: 3, message: 'Say what went wrong' }]} extra="What went wrong and what should have been done. The person is reminded of it when an AI assistant opens a ticket for them in the next 30 days.">
          <Input.TextArea rows={5} maxLength={2000} showCount />
        </Form.Item>
      </Form>
    </Modal>
  )
}
