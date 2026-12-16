'use client'

import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons'
import { AutoComplete, Button, Card, Empty, Flex, Form, Input, InputNumber, Layout, message, Modal, Popconfirm, Space, Spin, Tabs, Typography } from 'antd'
import { useEffect, useMemo, useState } from 'react'

import AdminMainColumn from '@/components/layout/AdminMainColumn'
import AdminSidebar from '@/components/layout/AdminSidebar'
import CommentHtml from '@/components/ticket/detail/CommentHtml'
import CommentWysiwyg from '@/components/ticket/detail/CommentWysiwyg'

type Info = { id: string; title: string; group: string; content: string; order: number }
type FormValues = { title: string; group: string; content: string; order: number }

/** Information for employees, one tab per group. Administrators and operations (HR) write it, the whole team reads it. */
export default function EmployeeInfoContent({ user }: { user: { id: string; email?: string | null; name?: string | null; role?: string | null } }) {
  const [collapsed, setCollapsed] = useState(false)
  const [rows, setRows] = useState<Info[] | null>(null)
  const [canEdit, setCanEdit] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [editing, setEditing] = useState<Info | 'new' | null>(null)
  const [saving, setSaving] = useState(false)
  const [form] = Form.useForm<FormValues>()

  useEffect(() => {
    let cancelled = false
    fetch('/api/employee-infos', { credentials: 'include' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Could not load')
        if (cancelled) return
        setRows(j.data ?? [])
        setCanEdit(!!j.can_edit)
      })
      .catch((e: Error) => {
        message.error(e.message)
        if (!cancelled) setRows([])
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  // Groups appear in the order of their first entry.
  const groups = useMemo(() => {
    const m = new Map<string, Info[]>()
    for (const r of rows ?? []) m.set(r.group, [...(m.get(r.group) ?? []), r])
    return [...m.entries()]
  }, [rows])

  const open = (row: Info | 'new') => {
    setEditing(row)
    form.resetFields()
    form.setFieldsValue(row === 'new' ? { order: 0, content: '' } : row)
  }
  const save = async () => {
    const v = await form.validateFields()
    setSaving(true)
    const isNew = editing === 'new'
    const res = await fetch(isNew ? '/api/employee-infos' : `/api/employee-infos/${(editing as Info).id}`, { method: isNew ? 'POST' : 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) })
    setSaving(false)
    if (!res.ok) return void message.error(((await res.json().catch(() => ({}))) as { error?: string }).error || 'Could not save')
    message.success('Saved')
    setEditing(null)
    setReloadKey((k) => k + 1)
  }
  const remove = async (id: string) => {
    const res = await fetch(`/api/employee-infos/${id}`, { method: 'DELETE', credentials: 'include' })
    if (!res.ok) return void message.error('Could not delete')
    setReloadKey((k) => k + 1)
  }

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <AdminSidebar user={{ ...user, role: user.role ?? undefined }} collapsed={collapsed} onCollapse={setCollapsed} />
      <AdminMainColumn collapsed={collapsed} user={user}>
        <Layout.Content style={{ padding: 24, width: '100%' }}>
          <Flex justify="space-between" align="center" wrap gap={12} style={{ marginBottom: 16 }}>
            <Typography.Title level={2} style={{ margin: 0 }}>Employee Information</Typography.Title>
            {canEdit ? <Button type="primary" icon={<PlusOutlined />} onClick={() => open('new')}>Add information</Button> : null}
          </Flex>
          {rows === null ? <Spin /> : groups.length === 0 ? <Empty description="No information yet" /> : (
            <Tabs
              items={groups.map(([group, items]) => ({
                key: group,
                label: group,
                children: (
                  <Space orientation="vertical" size={16} style={{ width: '100%' }}>
                    {items.map((it) => (
                      <Card
                        key={it.id}
                        title={it.title}
                        extra={canEdit ? (
                          <Space size={4}>
                            <Button size="small" icon={<EditOutlined />} aria-label="Edit" onClick={() => open(it)} />
                            <Popconfirm title="Delete this information?" okText="Delete" onConfirm={() => void remove(it.id)}>
                              <Button size="small" danger icon={<DeleteOutlined />} aria-label="Delete" />
                            </Popconfirm>
                          </Space>
                        ) : null}
                      >
                        <CommentHtml html={it.content} />
                      </Card>
                    ))}
                  </Space>
                ),
              }))}
            />
          )}
        </Layout.Content>
      </AdminMainColumn>
      <Modal title={editing === 'new' ? 'Add information' : 'Edit information'} open={editing !== null} onCancel={() => setEditing(null)} onOk={() => void save()} confirmLoading={saving} okText="Save" width={820} destroyOnHidden forceRender maskClosable={false}>
        <Form form={form} layout="vertical">
          <Form.Item name="title" label="Title" rules={[{ required: true, whitespace: true, message: 'Enter a title' }]}>
            <Input maxLength={200} />
          </Form.Item>
          <Flex gap={12}>
            <Form.Item name="group" label="Group" style={{ flex: 1 }} rules={[{ required: true, whitespace: true, message: 'Enter a group' }]} extra="Entries with the same group share a tab">
              <AutoComplete options={groups.map(([g]) => ({ value: g }))} placeholder="Type a new group or pick one" />
            </Form.Item>
            <Form.Item name="order" label="Order" extra="Smaller comes first">
              <InputNumber precision={0} style={{ width: 120 }} />
            </Form.Item>
          </Flex>
          <Form.Item name="content" label="Content">
            <CommentWysiwyg placeholder="Write the information" height="320px" />
          </Form.Item>
        </Form>
      </Modal>
    </Layout>
  )
}
