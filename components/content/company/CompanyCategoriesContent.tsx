'use client'

import { ArrowLeftOutlined, DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons'
import { Button, Form, Input, InputNumber, Layout, message, Modal, Popconfirm, Space, Table, Typography } from 'antd'
import { useCallback, useEffect, useState } from 'react'

import { CompanyCategoryBadgeChip } from '@/components/common/CompanyCategoryBadges'
import { SpaNavLink } from '@/components/common/SpaNavLink'
import AdminMainColumn from '@/components/layout/AdminMainColumn'
import AdminSidebar from '@/components/layout/AdminSidebar'

const { Content } = Layout
const { Title, Text } = Typography

type Row = { id: string; title: string; special_sign: string; color: string; description: string; sort_order: number; company_count: number }
type FormValues = { title: string; special_sign: string; color: string; description: string; sort_order: number }

/** Company categories: a title, a sign of up to three letters and a colour. Staff see the sign as a badge next to the company in tickets. */
export default function CompanyCategoriesContent({ user }: { user: { id: string; email?: string | null; name?: string | null; role?: string | null } }) {
  const [collapsed, setCollapsed] = useState(false)
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<Row | 'new' | null>(null)
  const [saving, setSaving] = useState(false)
  const [form] = Form.useForm<FormValues>()
  const sign = Form.useWatch('special_sign', form)
  const color = Form.useWatch('color', form)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/company-categories', { credentials: 'include' })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || res.statusText)
      setRows(j.data ?? [])
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not load the categories')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const open = (row: Row | 'new') => {
    setEditing(row)
    form.setFieldsValue(row === 'new' ? { title: '', special_sign: '', color: '#1677ff', description: '', sort_order: 0 } : { title: row.title, special_sign: row.special_sign, color: row.color, description: row.description, sort_order: row.sort_order })
  }

  const save = async () => {
    const v = await form.validateFields()
    setSaving(true)
    try {
      const isNew = editing === 'new'
      const res = await fetch(isNew ? '/api/company-categories' : `/api/company-categories/${(editing as Row).id}`, {
        method: isNew ? 'POST' : 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(v),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || res.statusText)
      message.success('Saved')
      setEditing(null)
      void load()
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  const remove = async (id: string) => {
    const res = await fetch(`/api/company-categories/${id}`, { method: 'DELETE', credentials: 'include' })
    if (!res.ok) message.error('Could not delete')
    void load()
  }

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <AdminSidebar user={{ ...user, role: user.role ?? undefined }} collapsed={collapsed} onCollapse={setCollapsed} />
      <AdminMainColumn collapsed={collapsed} user={user}>
        <Content style={{ padding: 24, width: '100%' }}>
          <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
            <div>
              <SpaNavLink href="/settings">
                <Button type="link" icon={<ArrowLeftOutlined />} style={{ paddingLeft: 0 }}>Back</Button>
              </SpaNavLink>
              <Title level={2} style={{ margin: '8px 0 0' }}>Company categories</Title>
              <Text type="secondary">
                A category is a short sign (up to three letters) on a colour. A company can have several. Staff see the signs as small badges next to the company in tickets; customers never see them.
                Give a company its categories when you edit the company.
              </Text>
            </div>
            <div>
              <Button type="primary" icon={<PlusOutlined />} onClick={() => open('new')}>New category</Button>
            </div>
            <Table
              rowKey="id"
              loading={loading}
              dataSource={rows}
              pagination={false}
              columns={[
                { title: 'Badge', width: 90, render: (_: unknown, r: Row) => <CompanyCategoryBadgeChip sign={r.special_sign} color={r.color} /> },
                { title: 'Title', dataIndex: 'title' },
                { title: 'Sign', dataIndex: 'special_sign', width: 90 },
                { title: 'Description', dataIndex: 'description', ellipsis: true },
                { title: 'Colour', dataIndex: 'color', width: 110 },
                { title: 'Order', dataIndex: 'sort_order', width: 80 },
                { title: 'Companies', dataIndex: 'company_count', width: 110 },
                {
                  title: '',
                  width: 100,
                  render: (_: unknown, r: Row) => (
                    <Space>
                      <Button size="small" icon={<EditOutlined />} onClick={() => open(r)} />
                      <Popconfirm
                        title="Delete this category?"
                        description={r.company_count > 0 ? `It is taken off the ${r.company_count} company(ies) that have it.` : undefined}
                        okText="Delete"
                        okButtonProps={{ danger: true }}
                        onConfirm={() => void remove(r.id)}
                      >
                        <Button size="small" danger icon={<DeleteOutlined />} />
                      </Popconfirm>
                    </Space>
                  ),
                },
              ]}
            />
          </Space>

          <Modal title={editing === 'new' ? 'New category' : 'Edit category'} open={editing !== null} onCancel={() => setEditing(null)} onOk={() => void save()} confirmLoading={saving} okText="Save" destroyOnHidden forceRender>
            <Form form={form} layout="vertical">
              <Form.Item name="title" label="Title" rules={[{ required: true, message: 'Give it a title' }]}>
                <Input maxLength={100} placeholder="For example Membership" />
              </Form.Item>
              <Form.Item name="description" label="Description" tooltip="Explains what this category means. Staff read it on the Reference page; customers never see it.">
                <Input.TextArea rows={3} maxLength={2000} showCount placeholder="For example: Pays for the monthly maintenance plan. Check the website every month." />
              </Form.Item>
              <Space align="start" size="large">
                <Form.Item name="special_sign" label="Sign (max 3 letters)" rules={[{ required: true, message: 'One to three letters' }]} normalize={(v: string) => [...(v ?? '')].slice(0, 3).join('')}>
                  <Input style={{ width: 120 }} placeholder="MEM" />
                </Form.Item>
                <Form.Item name="color" label="Colour">
                  <input type="color" style={{ width: 56, height: 32, padding: 0, border: 'none', background: 'none' }} />
                </Form.Item>
                <Form.Item name="sort_order" label="Order" tooltip="Smaller numbers come first">
                  <InputNumber min={0} max={10000} />
                </Form.Item>
              </Space>
              <div>
                <Text type="secondary">Preview: </Text>
                <CompanyCategoryBadgeChip sign={sign || '···'} color={color || '#1677ff'} />
              </div>
            </Form>
          </Modal>
        </Content>
      </AdminMainColumn>
    </Layout>
  )
}
