'use client'

import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons'
import { Button, Card, Empty, Flex, Input, message, Popconfirm, Space, Spin } from 'antd'
import { useCallback, useEffect, useState } from 'react'

type Habit = { id: string; content: string }

/** How this company likes things done. Any number of entries; they also come along when a ticket of the company is read through the API or MCP. */
export default function TabCompanyHabits({ companyId, canEdit }: { companyId: string; canEdit: boolean }) {
  const [rows, setRows] = useState<Habit[]>([])
  const [loading, setLoading] = useState(true)
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<Habit | null>(null)
  const [saving, setSaving] = useState(false)
  const base = `/api/companies/${companyId}/habits`

  const load = useCallback(() => {
    fetch(base, { credentials: 'include' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Could not load the habits')
        setRows(j.data ?? [])
      })
      .catch((e: Error) => message.error(e.message))
      .finally(() => setLoading(false))
  }, [base])

  useEffect(() => {
    load()
  }, [load])

  const send = async (url: string, method: string, content?: string) => {
    setSaving(true)
    const res = await fetch(url, { method, credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: content === undefined ? undefined : JSON.stringify({ content }) })
    setSaving(false)
    if (!res.ok) {
      message.error(((await res.json().catch(() => ({}))) as { error?: string }).error || 'Could not save')
      return false
    }
    load()
    return true
  }

  if (loading) return <Spin />
  return (
    <Space orientation="vertical" size={12} style={{ width: '100%', maxWidth: 900 }}>
      {rows.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No habits yet" /> : null}
      {rows.map((h) => (
        <Card key={h.id} size="small">
          {editing?.id === h.id ? (
            <Space orientation="vertical" style={{ width: '100%' }}>
              <Input.TextArea autoSize={{ minRows: 3 }} maxLength={10000} value={editing.content} onChange={(e) => setEditing({ ...editing, content: e.target.value })} />
              <Space>
                <Button type="primary" loading={saving} disabled={!editing.content.trim()} onClick={() => void send(`${base}/${h.id}`, 'PATCH', editing.content).then((ok) => ok && setEditing(null))}>Save</Button>
                <Button onClick={() => setEditing(null)}>Cancel</Button>
              </Space>
            </Space>
          ) : (
            <Flex justify="space-between" align="flex-start" gap={12}>
              <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{h.content}</div>
              {canEdit ? (
                <Space size={4}>
                  <Button size="small" icon={<EditOutlined />} aria-label="Edit habit" onClick={() => setEditing(h)} />
                  <Popconfirm title="Delete this habit?" okText="Delete" onConfirm={() => void send(`${base}/${h.id}`, 'DELETE')}>
                    <Button size="small" danger icon={<DeleteOutlined />} aria-label="Delete habit" />
                  </Popconfirm>
                </Space>
              ) : null}
            </Flex>
          )}
        </Card>
      ))}
      {canEdit ? (
        <>
          <Input.TextArea autoSize={{ minRows: 3 }} maxLength={10000} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Write a habit of this company" />
          <div>
            <Button type="primary" icon={<PlusOutlined />} loading={saving} disabled={!draft.trim()} onClick={() => void send(base, 'POST', draft).then((ok) => ok && setDraft(''))}>Add habit</Button>
          </div>
        </>
      ) : null}
    </Space>
  )
}
