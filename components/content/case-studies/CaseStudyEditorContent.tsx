'use client'

import { Button, Card, DatePicker, Form, Input, Layout, message,Select, Space, Spin, Typography, Upload } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

import AdminMainColumn from '@/components/layout/AdminMainColumn'
import AdminSidebar from '@/components/layout/AdminSidebar'
import CommentWysiwyg from '@/components/ticket/detail/CommentWysiwyg'

const { Content } = Layout
const { Title, Text } = Typography
const { RangePicker } = DatePicker

type FormValues = { title: string; tags: string[]; period: [Dayjs | null, Dayjs | null] | null; release_date: Dayjs | null; status: 'draft' | 'published' | 'trash' }

export default function CaseStudyEditorContent({ id, user }: { id?: string; user: { id: string; email?: string | null; name?: string | null; role?: string | null } }) {
  const router = useRouter()
  const [form] = Form.useForm<FormValues>()
  const [collapsed, setCollapsed] = useState(false)
  const [content, setContent] = useState('')
  const [thumb, setThumb] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [loading, setLoading] = useState(Boolean(id))
  const [saving, setSaving] = useState(false)
  const [allTags, setAllTags] = useState<string[]>([])

  useEffect(() => {
    fetch('/api/case-studies?status=', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : { all_tags: [] }))
      .then((j) => setAllTags(j.all_tags ?? []))
      .catch(() => undefined)
    if (!id) return
    fetch(`/api/case-studies/${id}`, { credentials: 'include' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Not found')
        form.setFieldsValue({
          title: j.title,
          tags: j.tags ?? [],
          period: j.incident_from || j.incident_to ? ([j.incident_from ? dayjs(j.incident_from) : null, j.incident_to ? dayjs(j.incident_to) : null] as never) : undefined,
          release_date: j.release_date ? dayjs(j.release_date) : null,
          status: j.status,
        })
        setContent(j.content ?? '')
        setThumb(j.thumbnail_url ?? null)
      })
      .catch((e) => message.error(e instanceof Error ? e.message : 'Could not load'))
      .finally(() => setLoading(false))
  }, [id, form])

  const uploadThumb = async (file: File) => {
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('path', `case-studies/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`)
      const res = await fetch('/api/upload', { method: 'POST', body: fd, credentials: 'include' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || res.statusText)
      setThumb(j.url)
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Upload failed')
    } finally {
      setUploading(false)
    }
    return false
  }

  const save = async (v: FormValues) => {
    setSaving(true)
    try {
      const body = {
        title: v.title,
        content,
        tags: v.tags ?? [],
        incident_from: v.period?.[0]?.format('YYYY-MM-DD') ?? null,
        incident_to: v.period?.[1]?.format('YYYY-MM-DD') ?? null,
        release_date: v.release_date ? v.release_date.format('YYYY-MM-DD') : null,
        status: v.status,
        thumbnail_url: thumb,
      }
      const res = await fetch(id ? `/api/case-studies/${id}` : '/api/case-studies', { method: id ? 'PATCH' : 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || res.statusText)
      message.success('Saved')
      router.push(`/case-studies/${id ?? j.id}`)
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <AdminSidebar user={{ ...user, role: user.role ?? undefined }} collapsed={collapsed} onCollapse={setCollapsed} />
      <AdminMainColumn collapsed={collapsed} user={user}>
        <Content style={{ padding: 24, width: '100%' }}>
          <div style={{ maxWidth: 960, margin: '0 auto' }}>
            <Title level={2} style={{ marginTop: 0 }}>{id ? 'Edit case study' : 'New case study'}</Title>
            {loading ? (
              <div style={{ textAlign: 'center', padding: 60 }}><Spin /></div>
            ) : (
              <Form form={form} layout="vertical" requiredMark={false} onFinish={(v) => void save(v)} initialValues={{ status: 'draft', tags: [] }}>
                <Space orientation="vertical" size={16} style={{ width: '100%' }}>
                  <Card variant="borderless" style={{ borderRadius: 14 }}>
                    <Form.Item name="title" label="Title" rules={[{ required: true, whitespace: true, message: 'Give it a title' }]}>
                      <Input maxLength={300} placeholder="What happened, in a few words" />
                    </Form.Item>
                    <Form.Item name="period" label="When it happened" extra="The first and last day of the event this case study is about.">
                      <RangePicker style={{ width: '100%' }} allowEmpty={[true, true]} />
                    </Form.Item>
                    <Form.Item name="tags" label="Tags" extra="Type a tag and press Enter, or separate with a comma.">
                      <Select mode="tags" tokenSeparators={[',', ';']} placeholder="Tags" options={allTags.map((t) => ({ value: t, label: t }))} />
                    </Form.Item>
                    <Space size={16} wrap align="start">
                      <Form.Item name="release_date" label="Release date" extra="Staff see it from this day, and the dashboard tells them on the first day.">
                        <DatePicker />
                      </Form.Item>
                      <Form.Item name="status" label="Status" extra="Only published ones are visible to staff.">
                        <Select style={{ width: 160 }} options={[{ value: 'draft', label: 'Draft' }, { value: 'published', label: 'Published' }, { value: 'trash', label: 'Trash' }]} />
                      </Form.Item>
                    </Space>
                    <Form.Item label="Thumbnail">
                      <Space align="start" size={16}>
                        {thumb ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={thumb} alt="" style={{ width: 160, height: 100, objectFit: 'cover', borderRadius: 8 }} />
                        ) : (
                          <div style={{ width: 160, height: 100, borderRadius: 8, background: '#f2f3f7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Text type="secondary">No image</Text></div>
                        )}
                        <Space orientation="vertical" size={8}>
                          <Upload accept="image/*" showUploadList={false} beforeUpload={uploadThumb}>
                            <Button loading={uploading}>{thumb ? 'Change image' : 'Upload image'}</Button>
                          </Upload>
                          {thumb ? <Button danger type="text" onClick={() => setThumb(null)}>Remove</Button> : null}
                        </Space>
                      </Space>
                    </Form.Item>
                  </Card>
                  <Card variant="borderless" style={{ borderRadius: 14 }} title="Content">
                    <CommentWysiwyg value={content} onChange={setContent} placeholder="Write the case study: what happened, what we did, what we learned" height="420px" />
                  </Card>
                  <Space>
                    <Button type="primary" htmlType="submit" loading={saving} size="large" shape="round">Save</Button>
                    <Link href={id ? `/case-studies/${id}` : '/reference?tab=case-studies'}><Button size="large" shape="round">Cancel</Button></Link>
                  </Space>
                </Space>
              </Form>
            )}
          </div>
        </Content>
      </AdminMainColumn>
    </Layout>
  )
}
