'use client'

import { ArrowLeftOutlined, CheckCircleOutlined, CopyOutlined, DeleteOutlined, LinkOutlined, PlusOutlined, ReloadOutlined, SaveOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Descriptions, Input, Layout, message, Modal, Popconfirm, Select, Space, Spin, Tag, Typography } from 'antd'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useState } from 'react'

import LinkedNote from '@/components/content/maintenance/LinkedNote'
import PictureViewer, { type ViewerPicture } from '@/components/content/maintenance/PictureViewer'
import AdminMainColumn from '@/components/layout/AdminMainColumn'
import AdminSidebar from '@/components/layout/AdminSidebar'
import { NEED_CHECK } from '@/lib/maintenance-sources'

const { Content } = Layout
const { Title, Text } = Typography

type Item = {
  id: string
  section: string
  label: string
  options: string[]
  source: string | null
  status: string | null
  note: string
  link_url: string
  checked_on: string | null
  auto_filled: boolean
  edited: boolean
}
type Report = { id: string; website_id: string; template_name: string; template_key: string; period_date: string; status: string; conclusion: string; share_token: string | null; crawl_session_id: string | null }
type WpInfo = { site_id: string; snapshot_at: string | null; live_at: string | null; newer: boolean }
type Crawl = { id: string; created_at: string; total_pages: number; broken_pages: number }
type Header = { company_name: string; website_url: string; website_title: string; wp_version: string | null; php_version: string | null; developer: string | null }

const NA = 'N/A'

type UpdateChange = { kind: 'core' | 'plugin' | 'theme'; name: string; from: string | null; to: string | null }
type Updates = { changes: UpdateChange[]; checked_at: string | null } | null
type Previous = { id: string; period_date: string; statuses: Record<string, string> } | null

const KIND_LABEL: Record<UpdateChange['kind'], string> = { core: 'Core', plugin: 'Plugin', theme: 'Theme' }

/** Version changes as a small table: what, from, to (added and removed shown as such). */
function UpdateList({ changes }: { changes: UpdateChange[] }) {
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
      <thead>
        <tr style={{ textAlign: 'left', color: '#6b7280' }}>
          <th style={{ padding: '4px 8px', width: 80 }}>Type</th>
          <th style={{ padding: '4px 8px' }}>Name</th>
          <th style={{ padding: '4px 8px' }}>Change</th>
        </tr>
      </thead>
      <tbody>
        {changes.map((ch, i) => (
          <tr key={i} style={{ borderTop: '1px solid #f0f0f0' }}>
            <td style={{ padding: '4px 8px' }}>{KIND_LABEL[ch.kind]}</td>
            <td style={{ padding: '4px 8px' }}>{ch.name}</td>
            <td style={{ padding: '4px 8px', fontVariantNumeric: 'tabular-nums' }}>
              {ch.from === null ? `Added (${ch.to ?? '?'})` : ch.to === null ? `Removed (was ${ch.from})` : `${ch.from} → ${ch.to}`}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
/** A picture as a framed preview (browser or phone) like the shared report page: cut to a fixed height with a soft fade; a click opens the whole picture. */
function ShotFrame({ src, alt, mobile, onOpen }: { src: string; alt: string; mobile: boolean; onOpen: () => void }) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      style={{
        position: 'relative',
        overflow: 'hidden',
        background: '#fff',
        border: mobile ? '5px solid #2b3040' : '1px solid #e5e7eb',
        borderRadius: mobile ? 22 : 10,
        maxWidth: mobile ? 190 : undefined,
        margin: mobile ? '0 auto' : 0,
      }}
    >
      {!mobile ? (
        <div style={{ height: 24, background: '#eceef4', display: 'flex', alignItems: 'center', gap: 5, padding: '0 10px' }}>
          {[0, 1, 2].map((k) => (
            <i key={k} style={{ width: 8, height: 8, borderRadius: '50%', background: '#c3c8d4', display: 'block' }} />
          ))}
        </div>
      ) : null}
      <div style={{ height: 320, overflow: 'hidden', position: 'relative', cursor: 'zoom-in' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} loading="lazy" style={{ width: '100%', display: 'block' }} />
        <span style={{ position: 'absolute', right: 10, bottom: 10, zIndex: 1, fontSize: 12, background: '#1677ff', color: '#fff', borderRadius: 999, padding: '4px 12px' }}>View full page</span>
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 56, background: 'linear-gradient(transparent, rgba(255,255,255,.92))', pointerEvents: 'none' }} />
      </div>
    </div>
  )
}

export default function MaintenanceReportContent({ reportId, user }: { reportId: string; user: { id: string; email?: string | null; name?: string | null; role?: string | null } }) {
  const router = useRouter()
  const [collapsed, setCollapsed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [report, setReport] = useState<Report | null>(null)
  const [header, setHeader] = useState<Header | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [crawls, setCrawls] = useState<Crawl[]>([])
  const [wpInfo, setWpInfo] = useState<WpInfo | null>(null)
  const [refreshingWp, setRefreshingWp] = useState(false)
  const [comparison, setComparison] = useState<{ url: string; title: string; home: boolean; device: 'desktop' | 'mobile'; before: string; after: string | null; after_at: string | null }[]>([])
  const [capturingAfter, setCapturingAfter] = useState(false)
  const [viewer, setViewer] = useState<number | null>(null)
  const [updates, setUpdates] = useState<Updates>(null)
  const [previous, setPrevious] = useState<Previous>(null)
  const [conclusion, setConclusion] = useState('')
  const [dirty, setDirty] = useState<Set<string>>(new Set())
  const [conclusionDirty, setConclusionDirty] = useState(false)
  const [newItem, setNewItem] = useState<Record<string, string>>({})

  const apply = useCallback((body: { report: Report; header: Header; items: Item[]; crawls: Crawl[]; wp?: WpInfo | null; comparison?: { url: string; title: string; home: boolean; device: 'desktop' | 'mobile'; before: string; after: string | null; after_at: string | null }[] ; updates?: Updates; previous?: Previous}) => {
    setReport(body.report)
    setComparison(body.comparison ?? [])
    setUpdates(body.updates ?? null)
    setPrevious(body.previous ?? null)
    setWpInfo(body.wp ?? null)
    setCrawls(body.crawls ?? [])
    setHeader(body.header)
    setItems(body.items)
    setConclusion(body.report.conclusion)
    setDirty(new Set())
    setConclusionDirty(false)
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/maintenance-reports/${reportId}`, { credentials: 'include' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body?.error || res.statusText)
      apply(body)
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not load the report')
    } finally {
      setLoading(false)
    }
  }, [reportId, apply])

  useEffect(() => {
    void load()
  }, [load])

  const sections = useMemo(() => {
    const out: { name: string; items: Item[] }[] = []
    for (const i of items) {
      const last = out[out.length - 1]
      if (last && last.name === i.section) last.items.push(i)
      else out.push({ name: i.section, items: [i] })
    }
    return out
  }, [items])

  const change = (id: string, patch: Partial<Item>) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)))
    setDirty((prev) => new Set(prev).add(id))
  }

  const patch = async (payload: Record<string, unknown>, okText?: string) => {
    const res = await fetch(`/api/maintenance-reports/${reportId}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(body?.error || res.statusText)
    if (body.report) apply(body)
    if (okText) message.success(okText)
  }

  const save = async (extra: Record<string, unknown> = {}, okText = 'Saved') => {
    setSaving(true)
    try {
      const changed = items.filter((i) => dirty.has(i.id)).map((i) => ({ id: i.id, status: i.status ?? '', note: i.note, link_url: i.link_url }))
      await patch({ ...(changed.length ? { items: changed } : {}), ...(conclusionDirty ? { conclusion } : {}), ...extra }, okText)
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  const addItem = async (section: string) => {
    const label = (newItem[section] ?? '').trim()
    if (!label) return
    await save({ add_item: { section, label } }, 'Item added')
    setNewItem((prev) => ({ ...prev, [section]: '' }))
  }

  const captureAfter = async () => {
    setCapturingAfter(true)
    try {
      await save({ action: 'capture_after' }, 'After-update pictures taken')
    } finally {
      setCapturingAfter(false)
    }
  }

  const refreshAuto = async () => {
    setRefreshing(true)
    try {
      // Save what was typed first, so the refresh keeps those items.
      await save({ action: 'refresh' }, 'Automatic checks updated')
    } finally {
      setRefreshing(false)
    }
  }

  /** Looks at the site now (kept with this report's crawl), then runs the automatic checks again on the new data. */
  const refreshWp = async () => {
    if (!wpInfo || !report?.crawl_session_id) return
    setRefreshingWp(true)
    try {
      const res = await fetch(`/api/wp-monitor/sites/${wpInfo.site_id}/check`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ crawl_session_id: report.crawl_session_id }),
      })
      const j = (await res.json().catch(() => ({}))) as { report?: string; report_note?: string | null; error?: string }
      if (!res.ok) throw new Error(j.error || 'The check failed')
      if (j.report !== 'fresh') message.warning(`The site did not send a new report (${j.report_note ?? 'no answer'}); the last one is kept.`)
      await save({ action: 'refresh' }, 'WordPress data refreshed')
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not refresh')
    } finally {
      setRefreshingWp(false)
    }
  }

  const isFinal = report?.status === 'final'
  const shareUrl = report?.share_token && typeof window !== 'undefined' ? `${window.location.origin}/report/${report.share_token}` : ''
  const baUrl = shareUrl ? `${shareUrl}/before-after` : ''
  const copyBa = () => navigator.clipboard.writeText(baUrl).then(() => message.success('Before and after link copied'), () => message.error('Could not copy the link'))
  const copyShare = () => navigator.clipboard.writeText(shareUrl).then(() => message.success('Link copied'), () => message.error('Could not copy the link'))
  const hasChanges = dirty.size > 0 || conclusionDirty

  const markFinal = () => {
    const missingAfter = comparison.length > 0 && !comparison.some((c) => c.after)
    if (!missingAfter) return void save({ status: 'final' }, 'Report finalized')
    Modal.confirm({
      title: 'No after-update pictures yet',
      content: 'The customer will not see a before and after comparison. Take the after pictures first, or make the report final anyway.',
      okText: 'Make final anyway',
      cancelText: 'Go back',
      onOk: () => save({ status: 'final' }, 'Report finalized'),
    })
  }

  const deleteReport = async () => {
    if (!report) return
    const res = await fetch(`/api/maintenance-reports/${report.id}`, { method: 'DELETE', credentials: 'include' })
    const j = (await res.json().catch(() => ({}))) as { error?: string }
    if (!res.ok) return void message.error(j.error || 'Could not delete the report')
    message.success('Report deleted')
    router.back()
  }

  // Every before/after picture in one list, so the viewer can step through them.
  const hasAfter = comparison.some((c) => c.after)
  // The site sent newer data after the after-pictures were taken: an update done since then is not in them.
  const lastAfter = comparison.reduce((m, c) => (c.after_at && c.after_at > m ? c.after_at : m), '')
  const afterStale = hasAfter && !!wpInfo?.live_at && !!lastAfter && new Date(wpInfo.live_at).getTime() - new Date(lastAfter).getTime() > 10 * 60000
  const pictures: ViewerPicture[] = comparison.flatMap((c) => {
    const dev = c.device === 'mobile' ? 'Mobile' : 'Desktop'
    const out: ViewerPicture[] = [{ url: c.before, label: `${c.title} · ${dev} · Before`, mobile: c.device === 'mobile' }]
    if (c.after) out.push({ url: c.after, label: `${c.title} · ${dev} · After`, mobile: c.device === 'mobile' })
    return out
  })
  const openPicture = (url: string) => setViewer(Math.max(0, pictures.findIndex((p) => p.url === url)))

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <AdminSidebar user={{ ...user, role: user.role ?? undefined }} collapsed={collapsed} onCollapse={setCollapsed} />
      <AdminMainColumn collapsed={collapsed} user={user}>
        <Content style={{ padding: 24, margin: '0 auto', width: '100%', maxWidth: 1200 }}>
          <Space orientation="vertical" size="large" style={{ width: '100%' }}>
            <div>
              <Button type="link" icon={<ArrowLeftOutlined />} style={{ paddingLeft: 0 }} onClick={() => router.back()}>
                Back
              </Button>
              <Title level={2} style={{ margin: '8px 0 0' }}>
                {report?.template_name ?? 'Website maintenance report'}
              </Title>
            </div>

            {loading ? (
              <Spin />
            ) : !report || !header ? (
              <Alert type="error" showIcon title="Report not found" />
            ) : (
              <>
                <Card size="small">
                  <Descriptions size="small" column={{ xs: 1, md: 2 }}>
                    <Descriptions.Item label="Customer">{header.company_name}</Descriptions.Item>
                    <Descriptions.Item label="Maintenance date">{report.period_date}</Descriptions.Item>
                    <Descriptions.Item label="Website">
                      <a href={header.website_url} target="_blank" rel="noopener noreferrer">
                        {header.website_url}
                      </a>
                    </Descriptions.Item>
                    <Descriptions.Item label="Developer">{header.developer ?? '—'}</Descriptions.Item>
                    <Descriptions.Item label="WordPress version">{header.wp_version ?? '—'}</Descriptions.Item>
                    <Descriptions.Item label="PHP version">{header.php_version ?? '—'}</Descriptions.Item>
                  </Descriptions>
                  {wpInfo?.newer && !isFinal ? (
                    <Alert
                      style={{ marginTop: 12 }}
                      type="warning"
                      showIcon
                      title={wpInfo.snapshot_at ? 'The site has reported since this crawl was checked, so plugin updates and security data in this report may be out of date.' : 'The WordPress data of this site was never kept with this crawl, so the report uses the latest data.'}
                      action={<Button size="small" loading={refreshingWp} onClick={() => void refreshWp()}>Refresh WordPress data</Button>}
                    />
                  ) : null}
                  <Space wrap style={{ marginTop: 12 }}>
                    <Text type="secondary">Crawl:</Text>
                    <Select
                      style={{ minWidth: 280 }}
                      disabled={isFinal}
                      value={report.crawl_session_id ?? undefined}
                      placeholder="Latest crawl"
                      options={crawls.map((c) => ({ value: c.id, label: `${new Date(c.created_at).toLocaleString()} · ${c.total_pages} pages · ${c.broken_pages} broken` }))}
                      onChange={(v) => void save({ crawl_session_id: v }, 'Crawl changed, automatic checks updated')}
                    />
                  </Space>
                  <Space wrap style={{ marginTop: 12 }}>
                    <Tag color={isFinal ? 'green' : 'default'}>{isFinal ? 'Final' : 'Draft'}</Tag>
                    <Button icon={<ReloadOutlined />} loading={refreshing} disabled={isFinal} onClick={() => void refreshAuto()}>
                      Run automatic checks again
                    </Button>
                    <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!hasChanges} onClick={() => void save()}>
                      Save
                    </Button>
                    {isFinal ? (
                      <Button onClick={() => void save({ status: 'draft' }, 'Reopened as draft')}>Reopen</Button>
                    ) : (
                      <>
                        <Button icon={<CheckCircleOutlined />} loading={saving} onClick={markFinal}>
                          Mark as final
                        </Button>
                        <Popconfirm
                          title="Delete this draft report?"
                          description="Its checklist and notes are removed. This cannot be undone."
                          okText="Delete"
                          okButtonProps={{ danger: true }}
                          onConfirm={() => void deleteReport()}
                        >
                          <Button danger icon={<DeleteOutlined />}>Delete</Button>
                        </Popconfirm>
                      </>
                    )}
                  </Space>
                  {isFinal ? (
                    <Space wrap style={{ marginTop: 12 }}>
                      {shareUrl ? (
                        <>
                          <Input readOnly value={shareUrl} style={{ width: 420, maxWidth: '100%' }} prefix={<LinkOutlined />} />
                          <Button icon={<CopyOutlined />} onClick={() => void copyShare()}>Copy link</Button>
                          <Button loading={saving} onClick={() => void save({ action: 'share' }, 'New link made, the old one no longer works')}>New link</Button>
                          <Button onClick={() => void copyBa()}>Copy before and after link</Button>
                          <Button danger loading={saving} onClick={() => void save({ action: 'unshare' }, 'Sharing stopped')}>Stop sharing</Button>
                        </>
                      ) : (
                        <Button icon={<LinkOutlined />} loading={saving} onClick={() => void save({ action: 'share' }, 'Link created')}>Create share link for the customer</Button>
                      )}
                    </Space>
                  ) : null}
                </Card>

                {sections.map((sec, si) => (
                  <Card key={sec.name} size="small" title={`${String.fromCharCode(65 + si)}. ${sec.name}`} styles={{ body: { padding: 0 } }}>
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                        <thead>
                          <tr style={{ background: 'var(--ant-color-fill-quaternary, #fafafa)', textAlign: 'left' }}>
                            <th style={{ padding: '8px 12px', width: 40 }}>No</th>
                            <th style={{ padding: '8px 12px' }}>Item</th>
                            <th style={{ padding: '8px 12px', width: 110 }}>Date</th>
                            <th style={{ padding: '8px 12px', width: 260 }}>Status</th>
                            <th style={{ padding: '8px 12px', width: 340 }}>Note</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sec.items.map((it, n) => {
                            const good = it.status !== null && it.status === it.options[0]
                            const needCheck = it.status === NEED_CHECK
                            const problem = needCheck || (it.status !== null && it.status !== NA && !good && it.options.length > 1 && it.options.slice(1).includes(it.status))
                            return (
                              <tr key={it.id} style={{ borderTop: '1px solid var(--ant-color-border-secondary, #f0f0f0)', verticalAlign: 'top' }}>
                                <td style={{ padding: '8px 12px' }}>{n + 1}</td>
                                <td style={{ padding: '8px 12px' }}>
                                  {it.label}
                                  {!isFinal ? (
                                    <Button type="text" size="small" danger icon={<DeleteOutlined />} title="Remove this item from the report" style={{ marginLeft: 4 }} onClick={() => void save({ delete_item: it.id }, 'Item removed')} />
                                  ) : null}
                                  {it.source ? (
                                    <Tag style={{ marginLeft: 8 }} color={it.auto_filled && !it.edited ? 'blue' : 'default'}>
                                      {it.auto_filled && !it.edited ? 'auto' : it.edited ? 'edited' : 'no data'}
                                    </Tag>
                                  ) : null}
                                </td>
                                <td style={{ padding: '8px 12px', whiteSpace: 'nowrap' }}>{it.checked_on ?? '—'}</td>
                                <td style={{ padding: '8px 12px' }}>
                                  <Select
                                    style={{ width: '100%' }}
                                    allowClear
                                    placeholder="Choose"
                                    disabled={isFinal}
                                    status={problem ? 'warning' : undefined}
                                    value={it.status ?? undefined}
                                    options={[...it.options, ...(it.source ? [NEED_CHECK] : []), NA].map((o) => ({ value: o, label: o }))}
                                    onChange={(v) => change(it.id, { status: v ?? null })}
                                  />
                                  {previous?.statuses[it.label.trim().toLowerCase()] ? (
                                    <div style={{ fontSize: 11, color: '#8c8c8c', marginTop: 2 }} title={`Report of ${previous.period_date}`}>
                                      Last time: {previous.statuses[it.label.trim().toLowerCase()]}
                                    </div>
                                  ) : null}
                                </td>
                                <td style={{ padding: '8px 12px' }}>
                                  {isFinal ? (
                                    <LinkedNote text={[it.note, it.link_url && !it.note.includes(it.link_url) ? it.link_url : ''].filter(Boolean).join('\n')} fallbackLabel={it.source?.startsWith('shot_home') ? 'Homepage' : undefined} preview />
                                  ) : (
                                    <Space orientation="vertical" size={4} style={{ width: '100%' }}>
                                      <Input.TextArea autoSize={{ minRows: 1, maxRows: 6 }} value={it.note} onChange={(e) => change(it.id, { note: e.target.value })} placeholder="Note" />
                                      {it.link_url ? <LinkedNote text={it.link_url} fallbackLabel={it.source?.startsWith('shot_home') ? 'Homepage' : 'Open link'} /> : null}
                                    </Space>
                                  )}
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                    {!isFinal ? (
                      <Space.Compact style={{ width: '100%', padding: 12 }}>
                        <Input placeholder="Add an item to this section (only for this report)" value={newItem[sec.name] ?? ''} onChange={(e) => setNewItem((prev) => ({ ...prev, [sec.name]: e.target.value }))} onPressEnter={() => void addItem(sec.name)} />
                        <Button icon={<PlusOutlined />} loading={saving} onClick={() => void addItem(sec.name)}>Add</Button>
                      </Space.Compact>
                    ) : null}
                  </Card>
                ))}

                {updates ? (
                  <Card size="small" title={`What was updated (${updates.changes.length})`}>
                    <Space orientation="vertical" size={8} style={{ width: '100%' }}>
                      <Text type="secondary">
                        Compares the WordPress data kept with the crawl (before) with the latest data from the site{updates.checked_at ? ` (${new Date(updates.checked_at).toLocaleString()})` : ''}.
                        {isFinal ? ' Kept as it was when the report was made final.' : ' Press Check now on the website first if you just updated.'}
                      </Text>
                      {updates.changes.length === 0 ? <Text type="secondary">Nothing changed since the crawl.</Text> : <UpdateList changes={updates.changes} />}
                    </Space>
                  </Card>
                ) : null}

                {comparison.length > 0 ? (
                <Card
                  size="small"
                  title="Before and after the update"
                  extra={
                    <Button loading={capturingAfter} disabled={isFinal || !report.crawl_session_id} onClick={() => void captureAfter()}>
                      {hasAfter ? 'Take the after pictures again' : 'Take after-update pictures'}
                    </Button>
                  }
                >
                  <Space orientation="vertical" size={12} style={{ width: '100%' }}>
                    {afterStale && !isFinal ? (
                      <Alert
                        type="warning"
                        showIcon
                        title="The site sent newer data after the after-pictures were taken"
                        description={`After pictures: ${new Date(lastAfter).toLocaleString()}. Latest site data: ${new Date(wpInfo?.live_at as string).toLocaleString()}. If you updated something since, take the after pictures again.`}
                      />
                    ) : null}
                    <Text type="secondary">
                      The before pictures come from the crawl of this report. Press the button when the updates are done: it photographs the same pages again
                      (homepage first, at most four pages, desktop and mobile), which can take a couple of minutes. Press it again to retake them.
                    </Text>
                    {(
                      <>
                        {comparison.map((c) => (
                          <div key={`${c.url}|${c.device}`} style={{ border: '1px solid #e5e7eb', borderRadius: 12, padding: '16px 18px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 20, alignItems: 'start' }}>
                            <div style={{ gridColumn: '1 / -1' }}>
                              <Text strong style={{ fontSize: 15 }}>{c.title}</Text>
                              <Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>{c.device === 'mobile' ? 'Mobile' : 'Desktop'} · click a picture to look closer</Text>
                            </div>
                            <div>
                              <div style={{ fontSize: 12, color: '#6b7280', textAlign: 'center', marginBottom: 6 }}>Before</div>
                              <ShotFrame src={c.before} alt="Before" mobile={c.device === 'mobile'} onOpen={() => openPicture(c.before)} />
                            </div>
                            <div>
                              <div style={{ fontSize: 12, color: '#6b7280', textAlign: 'center', marginBottom: 6 }}>After</div>
                              {c.after ? (
                                <ShotFrame src={c.after} alt="After" mobile={c.device === 'mobile'} onOpen={() => openPicture(c.after as string)} />
                              ) : (
                                <div style={{ border: '1px dashed #d0d5dd', borderRadius: c.device === 'mobile' ? 22 : 10, height: 344, maxWidth: c.device === 'mobile' ? 190 : undefined, margin: c.device === 'mobile' ? '0 auto' : 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8c8c8c', fontSize: 12, textAlign: 'center', padding: 12 }}>
                                  Not taken yet
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </>
                    )}
                  </Space>
                </Card>
                ) : null}

                <Card size="small" title="Comments from developer">
                  {isFinal ? (
                    <Text style={{ whiteSpace: 'pre-wrap' }}>{conclusion || '—'}</Text>
                  ) : (
                    <Input.TextArea
                      autoSize={{ minRows: 4, maxRows: 14 }}
                      value={conclusion}
                      onChange={(e) => {
                        setConclusion(e.target.value)
                        setConclusionDirty(true)
                      }}
                      placeholder="Conclusion for the customer"
                    />
                  )}
                </Card>
              </>
            )}
          </Space>
        </Content>
      </AdminMainColumn>
      <PictureViewer pictures={pictures} index={viewer} onIndex={setViewer} onClose={() => setViewer(null)} />
    </Layout>
  )
}
