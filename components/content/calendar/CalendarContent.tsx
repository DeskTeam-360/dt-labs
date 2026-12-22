'use client'

import { DeleteOutlined, EditOutlined, GoogleOutlined, LeftOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons'
import { Alert, Badge, Button, Calendar, Card, Checkbox, DatePicker, Flex, Form, Input, Layout, message, Modal, Popconfirm, Popover, Segmented, Select, Space, Switch, Tabs, Tag, Typography } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import LeaveBalancePanel from '@/components/content/leave/LeaveBalancePanel'
import { LeaveRequestsPanel } from '@/components/content/leave/LeaveRequestContent'
import AdminMainColumn from '@/components/layout/AdminMainColumn'
import AdminSidebar from '@/components/layout/AdminSidebar'
import { CALENDAR_EVENT_TYPES, CALENDAR_TYPE_META, type CalendarEventOut, type CalendarEventType } from '@/lib/calendar-events'
import { LEAVE_TYPES, leaveLabel } from '@/lib/leave-types'

const { Content } = Layout
const { Title, Text } = Typography

type CalTicket = { id: number; title: string; due_date: string | null; status: string; priority: number | null; company_name: string | null }
type CalHoliday = { date: string; name: string }
type Person = { id: string; label: string }

type Pending = { id: string; user_id: string; name: string; leave_type: string; start_date: string; end_date: string; reason: string; mine: boolean }

type FormValues = {
  /** A calendar type, or `leave:<kind>` for leave */
  type: string
  title: string
  user_id?: string
  range: [Dayjs, Dayjs]
  repeat_yearly: boolean
  notes?: string
}

const DONE_STATUSES = ['closed', 'resolved', 'done', 'completed']
const MAX_IN_CELL = 3
type TypeOption = { label: string; value?: string; options?: { value: string; label: string }[] }
const NEEDS_PERSON = ['birthday', 'leave', 'duty']
/** Holidays are not calendar entries but days in the public holidays list, so they are edited by their date. */
const holidayAsEntry = (date: string, name: string): CalendarEventOut => ({
  id: `holiday:${date}`, type: 'holiday', title: name, start_date: date, end_date: date, user_id: null, user_name: null, repeat_yearly: false, notes: null, origin_start: date, origin_end: date,
})
const isLeaveChoice = (t?: string) => !!t && t.startsWith('leave:')

/**
 * The team calendar: birthdays, holidays, leave (cuti), duty (piket) and other events that are entered here,
 * together with the tickets that are due. Tickets and entries can be switched on and off.
 */
export default function CalendarContent({ user }: { user: { id: string; email?: string | null; name?: string | null; role?: string | null } }) {
  const [collapsed, setCollapsed] = useState(false)
  const [tab, setTab] = useState('calendar')
  const isManager = ['admin', 'operations'].includes((user.role ?? '').toLowerCase())
  const [scope, setScope] = useState<'mine' | 'all'>('mine')
  const [month, setMonth] = useState<Dayjs>(dayjs())
  const [selected, setSelected] = useState<Dayjs>(dayjs())
  const [mode, setMode] = useState<'month' | 'year'>('month')
  const [tickets, setTickets] = useState<CalTicket[]>([])
  const [holidays, setHolidays] = useState<CalHoliday[]>([])
  const [events, setEvents] = useState<CalendarEventOut[]>([])
  const [canEdit, setCanEdit] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [show, setShow] = useState<string[]>(['tickets', ...CALENDAR_EVENT_TYPES])
  const [people, setPeople] = useState<Person[]>([])
  const [editing, setEditing] = useState<CalendarEventOut | 'new' | null>(null)
  const [saving, setSaving] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [google, setGoogle] = useState<{ configured: boolean; connected: boolean; email: string | null } | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [pushing, setPushing] = useState(false)
  const [form] = Form.useForm<FormValues>()
  const formType = Form.useWatch('type', form)
  const [pending, setPending] = useState<Pending[]>([])
  /** Days being blocked with the mouse */
  const [drag, setDrag] = useState<{ a: Dayjs; b: Dayjs } | null>(null)
  const dragRef = useRef(drag)
  useEffect(() => {
    dragRef.current = drag
  }, [drag])

  // A whole year is loaded at once (a little beyond it for the grid's neighbouring days), so going to the next or previous month is instant.
  const from = month.startOf('year').subtract(7, 'day').format('YYYY-MM-DD')
  const to = month.endOf('year').add(7, 'day').format('YYYY-MM-DD')

  useEffect(() => {
    let cancelled = false
    fetch(`/api/calendar?from=${from}&to=${to}&scope=${scope}`, { credentials: 'include' })
      .then(async (r) => {
        const j = (await r.json()) as { tickets?: CalTicket[]; holidays?: CalHoliday[]; events?: CalendarEventOut[]; pending?: Pending[]; can_edit?: boolean; error?: string }
        if (!r.ok) throw new Error(j.error || 'Failed to load the calendar')
        if (cancelled) return
        setTickets(j.tickets ?? [])
        setHolidays(j.holidays ?? [])
        setEvents(j.events ?? [])
        setPending(j.pending ?? [])
        setCanEdit(!!j.can_edit)
        setError(null)
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [from, to, scope, reloadKey])

  // Every team member can connect their own Google account. Tell them how the connection went when Google sends them back.
  useEffect(() => {
    fetch('/api/calendar/google', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { configured: boolean; connected: boolean; email: string | null } | null) => setGoogle(j))
      .catch(() => {})
    const code = new URLSearchParams(window.location.search).get('google')
    if (code) {
      const text: Record<string, string> = {
        connected: 'Google Calendar connected',
        denied: 'Google access was not allowed',
        missing_config: 'Google sign-in is not set up on the server',
        forbidden: 'Only the team can connect Google Calendar',
        error: 'Could not connect Google Calendar',
      }
      if (code === 'connected') message.success(text[code])
      else message.error(text[code] ?? text.error)
      window.history.replaceState(null, '', '/calendar')
    }
  }, [reloadKey])

  useEffect(() => {
    if (!canEdit) return
    fetch('/api/users', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: Array<{ id: string; full_name?: string | null; email?: string | null; role?: string | null }>) => {
        if (!Array.isArray(rows)) return
        setPeople(
          rows
            .filter((u) => (u.role ?? '').toLowerCase() !== 'customer')
            .map((u) => ({ id: u.id, label: u.full_name || u.email || u.id }))
            .sort((a, b) => a.label.localeCompare(b.label))
        )
      })
      .catch(() => {})
  }, [canEdit])

  const ticketsByDay = useMemo(() => {
    const m = new Map<string, CalTicket[]>()
    for (const t of tickets) {
      if (!t.due_date) continue
      // The due moment counted on the WIB calendar day, whatever the browser time zone is.
      const key = dayjs(t.due_date).add(dayjs(t.due_date).utcOffset() * -1 + 7 * 60, 'minute').format('YYYY-MM-DD')
      m.set(key, [...(m.get(key) ?? []), t])
    }
    return m
  }, [tickets])

  /** Entries per day: a multi-day entry shows on every day it covers. */
  const eventsByDay = useMemo(() => {
    const m = new Map<string, CalendarEventOut[]>()
    const visible = events.filter((e) => show.includes(e.type))
    for (const e of visible) {
      for (let d = dayjs(e.start_date); !d.isAfter(dayjs(e.end_date), 'day'); d = d.add(1, 'day')) {
        const key = d.format('YYYY-MM-DD')
        m.set(key, [...(m.get(key) ?? []), e])
      }
    }
    return m
  }, [events, show])

  const holidayByDay = useMemo(() => new Map(holidays.map((h) => [h.date, h.name])), [holidays])
  const showTickets = show.includes('tickets')
  const showHolidays = show.includes('holiday')
  const isDone = (s: string) => DONE_STATUSES.includes(s.toLowerCase())

  const goTo = (d: Dayjs) => {
    setSelected(d)
    setMonth(d)
  }

  const openForm = (row: CalendarEventOut | 'new', range?: [Dayjs, Dayjs]) => {
    setEditing(row)
    if (row !== 'new' && row.type === 'leave') {
      // Leave that came from a request is edited with its kind of leave.
      fetch(`/api/calendar/events/${row.id}`, { credentials: 'include' })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { leave: { leave_type: string; reason: string } | null } | null) => {
          if (j?.leave) form.setFieldsValue({ type: `leave:${j.leave.leave_type}`, notes: j.leave.reason })
        })
        .catch(() => {})
    }
    if (row === 'new') {
      form.resetFields()
      form.setFieldsValue({ type: 'leave:flexible', range: range ?? [dayjs(), dayjs()], user_id: user.id, repeat_yearly: false })
    } else {
      form.setFieldsValue({
        type: row.type,
        title: row.title,
        user_id: row.user_id ?? undefined,
        range: [dayjs(row.origin_start), dayjs(row.origin_end)],
        repeat_yearly: row.repeat_yearly,
        notes: row.notes ?? undefined,
      })
    }
  }

  // Letting go of the mouse ends a block of days (a plain click is a block of one day) and opens the form with those dates.
  useEffect(() => {
    const up = () => {
      const d = dragRef.current
      if (!d) return
      dragRef.current = null
      setDrag(null)
      openForm('new', d.a.isAfter(d.b, 'day') ? [d.b, d.a] : [d.a, d.b])
    }
    window.addEventListener('mouseup', up)
    return () => window.removeEventListener('mouseup', up)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const cancelPending = async (id: string) => {
    const res = await fetch(`/api/leave-requests/${id}`, { method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'cancel' }) })
    if (!res.ok) return message.error(((await res.json().catch(() => ({}))) as { error?: string }).error || 'Failed to cancel')
    setReloadKey((k) => k + 1)
  }

  const nameOf = (id?: string) => people.find((p) => p.id === id)?.label

  // A sensible title for the usual cases, so entering one is two clicks.
  const suggestTitle = useCallback(
    (type: CalendarEventType, userId?: string) => {
      const n = nameOf(userId)
      if (!n) return ''
      if (type === 'birthday') return `${n}'s birthday`
      if (type === 'leave') return `${n} - leave`
      if (type === 'duty') return `${n} - duty`
      return ''
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [people]
  )

  const save = async () => {
    const v = await form.validateFields()
    setSaving(true)
    try {
      const isNew = editing === 'new'
      const start = v.range[0].format('YYYY-MM-DD')
      const end = v.range[1].format('YYYY-MM-DD')
      const leave = isNew && isLeaveChoice(v.type)
      const holiday = v.type === 'holiday'
      const url = holiday ? '/api/holidays' : leave ? '/api/leave-requests' : isNew ? '/api/calendar/events' : `/api/calendar/events/${(editing as CalendarEventOut).id}`
      const body = holiday
        ? { date: start, end_date: end, name: v.title, replace_date: isNew ? null : (editing as CalendarEventOut).origin_start }
        : leave
        ? { leave_type: v.type.slice(6), from: start, to: end, reason: v.notes ?? '', user_id: v.user_id ?? user.id }
        : isLeaveChoice(v.type)
        ? { leave_type: v.type.slice(6), start_date: start, end_date: end, notes: v.notes ?? '' }
        : { type: v.type, title: v.title, user_id: v.user_id ?? null, start_date: start, end_date: end, repeat_yearly: !!v.repeat_yearly, notes: v.notes ?? null }
      const res = await fetch(url, { method: isNew || holiday ? 'POST' : 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const j = (await res.json().catch(() => ({}))) as { error?: string; status?: string }
      if (!res.ok) throw new Error(j.error || 'Failed to save')
      if (j.status === 'pending') message.success('Request sent. It shows as waiting until HR or an administrator decides.')
      else message.success('Saved')
      setEditing(null)
      setReloadKey((k) => k + 1)
    } catch (e) {
      message.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const togglePick = (id: string, on: boolean) => setPicked((p) => (on ? [...new Set([...p, id])] : p.filter((x) => x !== id)))

  // Every entry of the month on screen (of the kinds that are switched on).
  const monthEntryIds = useMemo(
    () => [...new Set(events.filter((e) => show.includes(e.type) && e.end_date >= month.startOf('month').format('YYYY-MM-DD') && e.start_date <= month.endOf('month').format('YYYY-MM-DD')).map((e) => e.id))],
    [events, show, month]
  )

  const pushPicked = async () => {
    setPushing(true)
    try {
      const res = await fetch('/api/calendar/google/push', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event_ids: picked }),
      })
      const j = (await res.json().catch(() => ({}))) as { created?: number; updated?: number; failed?: Array<{ title: string; error: string }>; error?: string }
      if (!res.ok) throw new Error(j.error || 'Failed to send')
      const failed = j.failed?.length ?? 0
      const text = `${j.created ?? 0} added, ${j.updated ?? 0} updated in Google Calendar`
      if (failed) message.warning(`${text}. ${failed} failed: ${j.failed!.map((f) => f.title).slice(0, 3).join(', ')}`)
      else message.success(text)
      setPicked([])
      setReloadKey((k) => k + 1)
    } catch (e) {
      message.error((e as Error).message)
    } finally {
      setPushing(false)
    }
  }

  const disconnectGoogle = async () => {
    const res = await fetch('/api/calendar/google', { method: 'DELETE', credentials: 'include' })
    if (!res.ok) return message.error('Failed to disconnect')
    setGoogle((g) => (g ? { ...g, connected: false, email: null } : g))
    setPicked([])
    setReloadKey((k) => k + 1)
  }

  const remove = async (id: string) => {
    const res = await fetch(`/api/calendar/events/${id}`, { method: 'DELETE', credentials: 'include' })
    if (!res.ok) return message.error('Failed to delete')
    setReloadKey((k) => k + 1)
  }

  const removeHoliday = async (date: string) => {
    const res = await fetch(`/api/holidays?date=${date}`, { method: 'DELETE', credentials: 'include' })
    if (!res.ok) return message.error('Failed to delete')
    setReloadKey((k) => k + 1)
  }

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <AdminSidebar user={{ ...user, role: user.role ?? undefined }} collapsed={collapsed} onCollapse={setCollapsed} />
      <AdminMainColumn collapsed={collapsed} user={user}>
        <Content style={{ padding: 24, margin: '0 auto', width: '100%', maxWidth: 1200 }}>
          <Tabs
            activeKey={tab}
            onChange={setTab}
            items={[
              { key: 'calendar', label: 'Calendar' },
              { key: 'requests', label: 'Leave requests' },
              { key: 'balance', label: 'My leave balance' },
              { key: 'history', label: 'My leave history' },
            ]}
          />
          {tab === 'requests' ? <LeaveRequestsPanel manager={isManager} /> : null}
          {tab === 'balance' ? <LeaveBalancePanel userId={user.id} view="balance" /> : null}
          {tab === 'history' ? <LeaveBalancePanel userId={user.id} view="history" /> : null}
          <Space orientation="vertical" size="large" style={{ width: '100%', display: tab === 'calendar' ? undefined : 'none' }}>
            <Flex justify="space-between" align="center" wrap gap={12}>
              <div>
                <Title level={2} style={{ margin: 0 }}>Calendar</Title>
                <Text type="secondary">Hover a day to see what is on it. Click a day, or drag over several days, to add leave (WIB).</Text>
              </div>
              <Space wrap>
                <Segmented
                  value={scope}
                  onChange={(v) => setScope(v as 'mine' | 'all')}
                  options={[
                    { value: 'mine', label: 'My tickets' },
                    { value: 'all', label: 'All tickets' },
                  ]}
                />
                <Button type="primary" icon={<PlusOutlined />} onClick={() => openForm('new')}>
                  {canEdit ? 'Add entry' : 'Request leave'}
                </Button>
              </Space>
            </Flex>

            {google ? (
              <Card size="small">
                <Flex justify="space-between" align="center" gap={12} wrap>
                  {google.connected ? (
                    <>
                      <Space wrap>
                        <Tag icon={<GoogleOutlined />} color="blue" style={{ margin: 0 }}>Google Calendar: {google.email ?? 'connected'}</Tag>
                        <Text type="secondary">Tick entries in a day's popup, or pick the whole month, then send them to your own Google Calendar.</Text>
                      </Space>
                      <Space wrap>
                        <Button size="small" onClick={() => setPicked(monthEntryIds)} disabled={monthEntryIds.length === 0}>
                          Select this month ({monthEntryIds.length})
                        </Button>
                        <Button size="small" onClick={() => setPicked([])} disabled={picked.length === 0}>
                          Clear
                        </Button>
                        <Button type="primary" size="small" icon={<GoogleOutlined />} loading={pushing} disabled={picked.length === 0} onClick={() => void pushPicked()}>
                          Send {picked.length || ''} to Google Calendar
                        </Button>
                        <Popconfirm title="Disconnect Google Calendar?" description="Entries already in Google stay there, but later edits will no longer follow." okText="Disconnect" onConfirm={() => void disconnectGoogle()}>
                          <Button size="small" type="link">Disconnect</Button>
                        </Popconfirm>
                      </Space>
                    </>
                  ) : (
                    <>
                      <Text type="secondary">
                        {google.configured ? 'Connect your Google account to send these entries to your own Google Calendar.' : 'Google sign-in is not set up on the server yet.'}
                      </Text>
                      <Button icon={<GoogleOutlined />} disabled={!google.configured} href="/api/calendar/google/connect">
                        Connect Google Calendar
                      </Button>
                    </>
                  )}
                </Flex>
              </Card>
            ) : null}

            <Flex gap={8} wrap>
              <Tag.CheckableTag checked={showTickets} onChange={(c) => setShow((s) => (c ? [...s, 'tickets'] : s.filter((x) => x !== 'tickets')))}>
                Tickets due
              </Tag.CheckableTag>
              {CALENDAR_EVENT_TYPES.map((t) => (
                <Tag.CheckableTag key={t} checked={show.includes(t)} onChange={(c) => setShow((s) => (c ? [...s, t] : s.filter((x) => x !== t)))}>
                  {CALENDAR_TYPE_META[t].label}
                </Tag.CheckableTag>
              ))}
            </Flex>

            {error ? <Alert type="error" showIcon title={error} /> : null}

            <Card size="small">
              <Calendar
                value={selected}
                mode={mode}
                onSelect={(d, info) => {
                  goTo(d)
                  if (info.source === 'month') setMode('month')
                }}
                headerRender={() => (
                  <Flex justify="flex-end" align="center" gap={8} wrap style={{ paddingBottom: 12 }}>
                    <Button icon={<LeftOutlined />} aria-label="Previous" onClick={() => goTo(selected.subtract(1, mode))} />
                    <Button icon={<RightOutlined />} aria-label="Next" onClick={() => goTo(selected.add(1, mode))} />
                    <Button onClick={() => goTo(dayjs())}>Today</Button>
                    <Select
                      value={selected.year()}
                      onChange={(y) => goTo(selected.year(y))}
                      options={Array.from({ length: 21 }, (_, i) => dayjs().year() - 10 + i).map((y) => ({ value: y, label: y }))}
                      style={{ width: 90 }}
                    />
                    {mode === 'month' ? (
                      <Select
                        value={selected.month()}
                        onChange={(m) => goTo(selected.month(m))}
                        options={Array.from({ length: 12 }, (_, i) => ({ value: i, label: dayjs().month(i).format('MMM') }))}
                        style={{ width: 90 }}
                      />
                    ) : null}
                    <Segmented
                      value={mode}
                      onChange={(v) => setMode(v as 'month' | 'year')}
                      options={[
                        { value: 'month', label: 'Month' },
                        { value: 'year', label: 'Year' },
                      ]}
                    />
                  </Flex>
                )}
                fullCellRender={(d, info) => {
                  if (info.type === 'month') {
                    const first = d.startOf('month').format('YYYY-MM-DD')
                    const last = d.endOf('month').format('YYYY-MM-DD')
                    const mEvents = events.filter((e) => show.includes(e.type) && e.end_date >= first && e.start_date <= last)
                    const mTickets = showTickets ? [...ticketsByDay.entries()].filter(([k]) => k >= first && k <= last).flatMap(([, list]) => list) : []
                    const mHolidays = showHolidays ? holidays.filter((h) => h.date >= first && h.date <= last) : []
                    const fmt = (a: string, b: string) => (a === b ? dayjs(a).format('D') : `${dayjs(a).format('D')}-${dayjs(b).format('D')}`)
                    const rows: Array<{ key: string; node: React.ReactNode }> = [
                      ...mHolidays.map((h) => ({ key: `h${h.date}`, node: <Badge color="red" text={`${dayjs(h.date).format('D')} ${h.name}`} /> })),
                      ...mEvents.map((e) => ({
                        key: `e${e.id}${e.start_date}`,
                        node: <Badge color={CALENDAR_TYPE_META[e.type].color === 'default' ? 'gray' : CALENDAR_TYPE_META[e.type].color} text={`${fmt(e.start_date < first ? first : e.start_date, e.end_date > last ? last : e.end_date)} ${e.title}`} />,
                      })),
                      ...mTickets.map((t) => ({ key: `t${t.id}`, node: <Badge status={isDone(t.status) ? 'default' : 'processing'} text={`#${t.id} ${t.title}`} /> })),
                    ]
                    return (
                      <div className="ant-picker-cell-inner ant-picker-calendar-date">
                        <div className="ant-picker-calendar-date-value">{d.format('MMM')}</div>
                        <div className="ant-picker-calendar-date-content" style={{ maxHeight: 160, overflowY: 'auto' }}>
                          {rows.map((r) => (
                            <div key={r.key} style={{ fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.node}</div>
                          ))}
                        </div>
                      </div>
                    )
                  }
                  if (info.type !== 'date') return info.originNode
                  const k = d.format('YYYY-MM-DD')
                  const ev = eventsByDay.get(k) ?? []
                  const tk = showTickets ? (ticketsByDay.get(k) ?? []) : []
                  const hol = showHolidays ? holidayByDay.get(k) : undefined
                  const wait = show.includes('leave') ? pending.filter((p) => p.start_date <= k && p.end_date >= k) : []
                  const line = { fontSize: 12, whiteSpace: 'nowrap' as const, overflow: 'hidden', textOverflow: 'ellipsis' }
                  const lines: Array<{ key: string; node: React.ReactNode }> = [
                    ...(hol ? [{ key: 'h', node: <Badge color="red" text={hol} /> }] : []),
                    ...ev.map((e) => ({ key: `e${e.id}`, node: <Badge color={CALENDAR_TYPE_META[e.type].color === 'default' ? 'gray' : CALENDAR_TYPE_META[e.type].color} text={e.title} /> })),
                    ...wait.map((p) => ({ key: `p${p.id}`, node: <span style={{ color: '#ad6800' }}>⏳ {p.name} · {leaveLabel(p.leave_type)}</span> })),
                    ...tk.map((t) => ({ key: `t${t.id}`, node: <Badge status={isDone(t.status) ? 'default' : 'processing'} text={`#${t.id} ${t.title}`} /> })),
                  ]
                  const blocked = !!drag && !d.isBefore(drag.a.isAfter(drag.b, 'day') ? drag.b : drag.a, 'day') && !d.isAfter(drag.a.isAfter(drag.b, 'day') ? drag.a : drag.b, 'day')
                  const popup =
                    lines.length === 0 ? null : (
                      <div style={{ width: 340, maxHeight: 340, overflowY: 'auto' }}>
                        {hol ? (
                          <Flex justify="space-between" align="flex-start" gap={8} style={{ marginBottom: 8 }}>
                            <Tag color="red" style={{ margin: 0, whiteSpace: 'normal' }}>Holiday: {hol}</Tag>
                            {canEdit ? (
                              <Space size={4}>
                                <Button size="small" icon={<EditOutlined />} onClick={() => openForm(holidayAsEntry(k, hol))} aria-label="Edit holiday" />
                                <Popconfirm title="Remove this holiday?" description="It becomes a normal day again in team availability too." okText="Remove" onConfirm={() => void removeHoliday(k)}>
                                  <Button size="small" danger icon={<DeleteOutlined />} aria-label="Remove holiday" />
                                </Popconfirm>
                              </Space>
                            ) : null}
                          </Flex>
                        ) : null}
                        <Flex vertical gap={10}>
                          {ev.map((e) => (
                            <Flex key={`${e.id}-${e.start_date}`} justify="space-between" align="flex-start" gap={8}>
                              <div>
                                <Space size={6} wrap>
                                  {google?.connected ? <Checkbox checked={picked.includes(e.id)} onChange={(x) => togglePick(e.id, x.target.checked)} /> : null}
                                  <Tag color={CALENDAR_TYPE_META[e.type].color} style={{ margin: 0 }}>{CALENDAR_TYPE_META[e.type].label}</Tag>
                                  <Text strong>{e.title}</Text>
                                </Space>
                                <div>
                                  <Text type="secondary" style={{ fontSize: 12 }}>
                                    {e.start_date !== e.end_date ? `${dayjs(e.start_date).format('MMM D')} - ${dayjs(e.end_date).format('MMM D')}` : ''}
                                    {e.repeat_yearly ? ' · every year' : ''}
                                    {e.synced ? ' · in your Google Calendar' : ''}
                                  </Text>
                                </div>
                                {e.notes ? <Text type="secondary" style={{ fontSize: 12 }}>{e.notes}</Text> : null}
                              </div>
                              {canEdit ? (
                                <Space size={4}>
                                  <Button size="small" icon={<EditOutlined />} onClick={() => openForm(e)} aria-label="Edit entry" />
                                  <Popconfirm title="Delete this entry?" description={e.repeat_yearly ? 'It repeats every year; all years are removed.' : e.type === 'leave' ? 'The days are given back in team availability.' : undefined} okText="Delete" onConfirm={() => void remove(e.id)}>
                                    <Button size="small" danger icon={<DeleteOutlined />} aria-label="Delete entry" />
                                  </Popconfirm>
                                </Space>
                              ) : null}
                            </Flex>
                          ))}
                          {wait.map((p) => (
                            <Flex key={p.id} justify="space-between" align="flex-start" gap={8}>
                              <div>
                                <Space size={6} wrap>
                                  <Tag color="gold" style={{ margin: 0 }}>Waiting</Tag>
                                  <Text strong>{p.name} · {leaveLabel(p.leave_type)}</Text>
                                </Space>
                                {p.reason ? <div><Text type="secondary" style={{ fontSize: 12 }}>{p.reason}</Text></div> : null}
                              </div>
                              <Space size={4}>
                                {canEdit && !p.mine ? <Link href={`/leave-request?request=${p.id}&action=approve`}>Decide</Link> : null}
                                {p.mine ? (
                                  <Popconfirm title="Cancel this request?" okText="Cancel request" cancelText="Keep" onConfirm={() => void cancelPending(p.id)}>
                                    <Button size="small">Cancel</Button>
                                  </Popconfirm>
                                ) : null}
                              </Space>
                            </Flex>
                          ))}
                          {tk.length ? <Text type="secondary" style={{ fontSize: 12 }}>{tk.length} ticket(s) due</Text> : null}
                          {tk.map((t) => (
                            <a key={t.id} href={`/tickets/${t.id}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13 }}>
                              #{t.id} - {t.title} <Text type="secondary" style={{ fontSize: 12 }}>{t.company_name ?? ''} {dayjs(t.due_date).format('HH:mm')}</Text>
                            </a>
                          ))}
                        </Flex>
                      </div>
                    )
                  const cell = (
                    <div
                      className="ant-picker-cell-inner ant-picker-calendar-date"
                      style={{ userSelect: 'none', cursor: 'pointer', background: blocked ? 'var(--ant-color-primary-bg)' : undefined }}
                      onMouseDown={(x) => {
                        if (x.button !== 0) return
                        dragRef.current = { a: d, b: d }
                        setDrag({ a: d, b: d })
                      }}
                      onMouseEnter={() => {
                        if (!dragRef.current) return
                        dragRef.current = { a: dragRef.current.a, b: d }
                        setDrag(dragRef.current)
                      }}
                      onClick={(x) => x.stopPropagation()}
                    >
                      <div className="ant-picker-calendar-date-value">{d.format('DD')}</div>
                      <div className="ant-picker-calendar-date-content">
                        {lines.slice(0, MAX_IN_CELL).map((l) => (
                          <div key={l.key} style={line}>{l.node}</div>
                        ))}
                        {lines.length > MAX_IN_CELL ? <Text type="secondary" style={{ fontSize: 12 }}>+{lines.length - MAX_IN_CELL} more</Text> : null}
                      </div>
                    </div>
                  )
                  return popup ? (
                    <Popover content={popup} title={d.format('dddd, MMM D')} placement="right" mouseEnterDelay={0.25} open={drag ? false : undefined}>
                      {cell}
                    </Popover>
                  ) : (
                    cell
                  )
                }}
              />
            </Card>
          </Space>
        </Content>
      </AdminMainColumn>

      <Modal
        title={editing === 'new' ? (canEdit ? 'Add entry' : 'Request leave') : 'Edit entry'}
        open={editing !== null}
        onCancel={() => setEditing(null)}
        onOk={() => void save()}
        confirmLoading={saving}
        okText={editing === 'new' && !canEdit ? 'Send request' : 'Save'}
        destroyOnHidden
        forceRender
      >
        <Form
          form={form}
          layout="vertical"
          onValuesChange={(changed, all) => {
            // Birthdays come back every year; the title is suggested from the person.
            if ('type' in changed) {
              form.setFieldsValue({ repeat_yearly: changed.type === 'birthday' })
            }
            if (('user_id' in changed || 'type' in changed) && !all.title) {
              const t = suggestTitle(all.type as CalendarEventType, all.user_id)
              if (t) form.setFieldsValue({ title: t })
            }
          }}
        >
          <Form.Item name="type" label="Type" rules={[{ required: true }]}>
            <Select
              options={
                (editing === 'new' || isLeaveChoice(formType)
                  ? [
                      { label: 'Leave', options: LEAVE_TYPES.map((t) => ({ value: `leave:${t.value}`, label: t.label })) },
                      ...(canEdit && editing === 'new' ? [{ label: 'Other', options: CALENDAR_EVENT_TYPES.filter((t) => t !== 'leave').map((t) => ({ value: t, label: CALENDAR_TYPE_META[t].label })) }] : []),
                    ]
                  : CALENDAR_EVENT_TYPES.filter((t) => (t === 'holiday') === (formType === 'holiday')).map((t) => ({ value: t, label: CALENDAR_TYPE_META[t].label }))) as TypeOption[]
              }
            />
          </Form.Item>
          {canEdit && formType !== 'holiday' && (editing === 'new' || !isLeaveChoice(formType)) ? (
            <Form.Item
              name="user_id"
              label="Person"
              rules={[{ required: isLeaveChoice(formType) || NEEDS_PERSON.includes(formType), message: 'Choose the person' }]}
              extra={isLeaveChoice(formType) ? 'Leave entered by you is approved at once.' : NEEDS_PERSON.includes(formType) ? undefined : 'Optional'}
            >
              <Select allowClear showSearch optionFilterProp="label" placeholder="Choose a person" options={people.map((p) => ({ value: p.id, label: p.label }))} />
            </Form.Item>
          ) : null}
          {!isLeaveChoice(formType) ? (
            <Form.Item name="title" label="Title" rules={[{ required: true, whitespace: true, message: 'Enter a title' }]} extra={formType === 'holiday' ? 'A day off for everyone. It is also saved in Team Availability.' : undefined}>
              <Input maxLength={200} />
            </Form.Item>
          ) : null}
          <Form.Item name="range" label="Date" rules={[{ required: true, message: 'Choose the date' }]}>
            <DatePicker.RangePicker allowClear={false} style={{ width: '100%' }} />
          </Form.Item>
          <LeaveOverlapWarning form={form} active={editing === 'new' && isLeaveChoice(formType)} />
          {!isLeaveChoice(formType) && formType !== 'holiday' ? (
            <Form.Item name="repeat_yearly" label="Repeats every year" valuePropName="checked">
              <Switch />
            </Form.Item>
          ) : null}
          <Form.Item hidden={formType === 'holiday'} name="notes" label={isLeaveChoice(formType) ? 'Notes / reason' : 'Notes'} rules={[{ required: isLeaveChoice(formType) && !canEdit, whitespace: true, message: 'Give a reason' }]}>
            <Input.TextArea rows={3} maxLength={2000} />
          </Form.Item>
        </Form>
      </Modal>
    </Layout>
  )
}

/** Colleagues already off on the chosen days: a warning, never a block. */
function LeaveOverlapWarning({ form, active }: { form: ReturnType<typeof Form.useForm<FormValues>>[0]; active: boolean }) {
  const range = Form.useWatch('range', form)
  const person = Form.useWatch('user_id', form)
  const from = range?.[0]?.format('YYYY-MM-DD')
  const to = range?.[1]?.format('YYYY-MM-DD')
  const [found, setFound] = useState<{ key: string; names: string[] }>({ key: '', names: [] })
  const key = active && from && to ? `${from}|${to}|${person ?? ''}` : ''

  useEffect(() => {
    if (!key) return
    const [f, t, p] = key.split('|')
    let cancelled = false
    fetch(`/api/leave-requests/overlap?from=${f}&to=${t}${p ? `&for_user=${p}` : ''}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: { name: string }[] }) => {
        if (!cancelled) setFound({ key, names: [...new Set((j.data ?? []).map((o) => o.name))] })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [key])

  if (!key || found.key !== key || found.names.length === 0) return null
  return <Alert type="warning" showIcon style={{ marginBottom: 16 }} title={`Also off on these days: ${found.names.join(', ')}`} />
}
