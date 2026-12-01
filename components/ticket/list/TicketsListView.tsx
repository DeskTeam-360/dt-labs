'use client'

import {
  DeleteOutlined,
  EditOutlined,
  HolderOutlined,
  InboxOutlined,
  RobotOutlined,
  SettingOutlined,
  SyncOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import {
  Button,
  Flex,
  Modal,
  Popover,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
} from 'antd'
import { useRouter } from 'next/navigation'
import type { Key } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import CompanyCategoryBadges from '@/components/common/CompanyCategoryBadges'
import { KANBAN_SEMANTIC_BLUE, kanbanTagStyle } from '@/lib/kanban-tag-chip-style'
import { isClosedLikeTicketStatus } from '@/lib/ticket-status-workflow'

import type { StatusColumn, TicketRecord, TicketSortField, TicketSortOrder } from './types'
import {
  sortTickets,
  TICKETS_LIST_SORT_BY,
  TICKETS_LIST_SORT_ORDER,
} from './types'

type ColKey = 'company' | 'priority' | 'type' | 'tags' | 'due_date' | 'team' | 'status' | 'created_at' | 'updated_at' | 'last_activity'

const ALL_COL_KEYS: ColKey[] = ['company', 'priority', 'type', 'tags', 'due_date', 'team', 'status', 'created_at', 'updated_at', 'last_activity']
const COL_LABELS: Record<ColKey, string> = {
  company: 'Company', priority: 'Priority', type: 'Type',
  tags: 'Tags', due_date: 'Due date', team: 'Team', status: 'Status', created_at: 'Date created', updated_at: 'Last update', last_activity: 'Last activity',
}
const LS_KEY = 'tickets_list_col_config'

interface ColConfig { order: ColKey[]; hidden: ColKey[] }

const CUSTOMER_HIDDEN_COLS: ColKey[] = ['company', 'team', 'last_activity']

/** Customers never get the staff-only Last activity column. */
function readColConfig(isCustomer = false): ColConfig {
  const cfg = readColConfigRaw(isCustomer)
  return isCustomer ? { order: cfg.order.filter((k) => k !== 'last_activity'), hidden: cfg.hidden.filter((k) => k !== 'last_activity') } : cfg
}

function readColConfigRaw(isCustomer = false): ColConfig {
  const defaultHidden = isCustomer ? [...CUSTOMER_HIDDEN_COLS] : []
  try {
    const key = isCustomer ? `${LS_KEY}_customer` : LS_KEY
    const raw = localStorage.getItem(key)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ColConfig>
      const saved = (parsed.order ?? ALL_COL_KEYS).filter((k): k is ColKey => ALL_COL_KEYS.includes(k as ColKey))
      // Columns added after the user saved their layout are appended instead of staying hidden forever.
      const order = [...saved, ...ALL_COL_KEYS.filter((k) => !saved.includes(k))]
      const hidden = (parsed.hidden ?? defaultHidden).filter((k): k is ColKey => ALL_COL_KEYS.includes(k as ColKey))
      return { order, hidden }
    }
  } catch { /* ignore */ }
  return { order: [...ALL_COL_KEYS], hidden: defaultHidden }
}

interface TicketsListViewProps {
  tickets: TicketRecord[]
  allStatusColumns: StatusColumn[]
  isCustomer?: boolean
  filterTicketType?: 'spam' | 'trash' | null
  canDeleteTicket?: boolean
  onEdit: (ticket: TicketRecord) => void
  onDelete: (id: number) => void
  onBulkMoveToSpam?: (ids: number[]) => void | Promise<void>
  onBulkMoveToTrash?: (ids: number[]) => void | Promise<void>
  /** Trash only, admin only. */
  onBulkDeletePermanently?: (ids: number[]) => void | Promise<void>
  /** Ids of every ticket in the current list (all pages), for "select all". */
  onSelectAllMatching?: () => Promise<number[]>
  onFilterByStatus?: (statusSlug: string) => void
  onFilterByTag?: (tagId: string) => void
  onFilterByCompany?: (companyId: string) => void
  sortBy?: TicketSortField
  sortOrder?: TicketSortOrder
  /** Server-side paging: `tickets` is already the current page. */
  serverPaging?: { page: number; pageSize: number; total: number; onChange: (page: number, pageSize: number) => void }
  /** Server-side sorting driven by column headers. */
  serverSort?: { sortBy: TicketSortField; sortOrder: TicketSortOrder; onChange: (sortBy: TicketSortField, sortOrder: TicketSortOrder) => void }
  loading?: boolean
}

const SORTABLE_COLUMN_FIELDS: Partial<Record<string, TicketSortField>> = {
  id: 'id',
  title: 'title',
  company: 'company',
  priority: 'priority',
  type: 'type',
  due_date: 'due_date',
  team: 'team',
  status: 'status',
  created_at: 'created_at',
  updated_at: 'updated_at',
}

export default function TicketsListView({
  tickets,
  allStatusColumns,
  isCustomer = false,
  filterTicketType = null,
  canDeleteTicket = false,
  onEdit,
  onDelete,
  onBulkMoveToSpam,
  onBulkMoveToTrash,
  onBulkDeletePermanently,
  onSelectAllMatching,
  onFilterByStatus,
  onFilterByTag,
  onFilterByCompany,
  sortBy = TICKETS_LIST_SORT_BY,
  sortOrder = TICKETS_LIST_SORT_ORDER,
  serverPaging,
  serverSort,
  loading = false,
}: TicketsListViewProps) {
  const router = useRouter()

  const [pagination, setPagination] = useState(() => {
    try {
      const raw = sessionStorage.getItem('tickets_list_page')
      if (raw) return JSON.parse(raw) as { current: number; pageSize: number }
    } catch { /* ignore */ }
    return { current: 1, pageSize: 15 }
  })
  const [selectedRowKeys, setSelectedRowKeys] = useState<Key[]>([])
  const lsKey = isCustomer ? `${LS_KEY}_customer` : LS_KEY
  const [colConfig, setColConfig] = useState<ColConfig>(() => readColConfig(isCustomer))
  const [colPopoverOpen, setColPopoverOpen] = useState(false)
  const dragKey = useRef<ColKey | null>(null)

  const saveColConfig = useCallback((cfg: ColConfig) => {
    setColConfig(cfg)
    try { localStorage.setItem(lsKey, JSON.stringify(cfg)) } catch { /* ignore */ }
  }, [lsKey])

  const toggleCol = useCallback((key: ColKey) => {
    setColConfig((prev) => {
      const hidden = prev.hidden.includes(key)
        ? prev.hidden.filter((k) => k !== key)
        : [...prev.hidden, key]
      const next = { ...prev, hidden }
      try { localStorage.setItem(lsKey, JSON.stringify(next)) } catch { /* ignore */ }
      return next
    })
  }, [lsKey])

  const sortedTickets = useMemo(
    () => (serverPaging ? tickets : sortTickets(tickets, sortBy, sortOrder)),
    [tickets, sortBy, sortOrder, serverPaging]
  )

  /** Header sort state for server sorting (antd's controlled `sortOrder`). */
  const withServerSort = <T extends { key: string }>(col: T) => {
    const field = SORTABLE_COLUMN_FIELDS[col.key]
    if (!serverSort || !field) return col
    return {
      ...col,
      sorter: true,
      sortDirections: ['ascend', 'descend'] as ('ascend' | 'descend')[],
      sortOrder:
        serverSort.sortBy === field ? (serverSort.sortOrder === 'asc' ? ('ascend' as const) : ('descend' as const)) : null,
    }
  }

  const effectivePagination = useMemo(() => {
    const totalListPages = Math.max(1, Math.ceil(sortedTickets.length / pagination.pageSize))
    return pagination.current > totalListPages ? { ...pagination, current: totalListPages } : pagination
  }, [sortedTickets.length, pagination])

  useEffect(() => {
    try { sessionStorage.setItem('tickets_list_page', JSON.stringify(effectivePagination)) } catch { /* ignore */ }
  }, [effectivePagination])

  const bulkEnabled = !isCustomer && (onBulkMoveToSpam || onBulkMoveToTrash || onBulkDeletePermanently)
  const [selectingAll, setSelectingAll] = useState(false)
  const inSpamFolder = filterTicketType === 'spam'
  const inTrashFolder = filterTicketType === 'trash'
  const selectedIds = selectedRowKeys.map((k) => Number(k)).filter((n) => !Number.isNaN(n))

  const runBulkSpam = () => {
    if (!onBulkMoveToSpam || selectedIds.length === 0) return
    Modal.confirm({
      title: 'Move to spam',
      content: `Mark ${selectedIds.length} ticket(s) as spam? Open Spam from the sidebar to review or move them to trash.`,
      okText: 'Move to spam',
      cancelText: 'Cancel',
      onOk: async () => {
        await onBulkMoveToSpam(selectedIds)
        setSelectedRowKeys([])
      },
    })
  }

  const runBulkPurge = () => {
    if (!onBulkDeletePermanently || selectedIds.length === 0) return
    Modal.confirm({
      title: `Delete ${selectedIds.length} ticket(s) permanently?`,
      content: 'This removes the tickets with their comments, attachments, time entries and history. It cannot be undone.',
      okText: 'Delete permanently',
      okButtonProps: { danger: true },
      cancelText: 'Cancel',
      onOk: async () => {
        await onBulkDeletePermanently(selectedIds)
        setSelectedRowKeys([])
      },
    })
  }

  const selectEverything = async () => {
    if (!onSelectAllMatching) return
    setSelectingAll(true)
    try {
      setSelectedRowKeys(await onSelectAllMatching())
    } finally {
      setSelectingAll(false)
    }
  }

  const runBulkTrash = () => {
    if (!onBulkMoveToTrash || selectedIds.length === 0) return
    Modal.confirm({
      title: 'Move to trash',
      content: `Move ${selectedIds.length} ticket(s) to trash? You can open Trash from the sidebar to review or restore.`,
      okText: 'Move to trash',
      cancelText: 'Cancel',
      onOk: async () => {
        await onBulkMoveToTrash(selectedIds)
        setSelectedRowKeys([])
      },
    })
  }

  const allColDefs = useMemo(() => ({
    company: {
      title: 'Company', dataIndex: ['company', 'name'], key: 'company', ellipsis: true,
      render: (_: unknown, record: TicketRecord) =>
        record.company ? (
          <>
            <span
              style={{ color: onFilterByCompany ? '#1677ff' : undefined, cursor: onFilterByCompany ? 'pointer' : undefined, textDecoration: onFilterByCompany ? 'underline' : undefined }}
              title={onFilterByCompany ? 'Filter by this company' : undefined}
              onClick={onFilterByCompany ? (e) => { e.stopPropagation(); onFilterByCompany(record.company!.id) } : undefined}
            >{record.company.name}</span>
            <CompanyCategoryBadges categories={record.company.categories} />
          </>
        ) : '—',
    },
    priority: {
      title: 'Priority', key: 'priority', width: 100, align: 'center' as const,
      render: (_: unknown, record: TicketRecord) =>
        record.priority != null && record.priority > 0
          ? <Tag style={kanbanTagStyle({ neutral: true })}>P{record.priority}</Tag>
          : '—',
    },
    type: {
      title: 'Type', key: 'type', width: 140,
      render: (_: unknown, record: TicketRecord) =>
        record.type
          ? <Tag style={kanbanTagStyle({ ...(record.type.color ? { fillHex: record.type.color } : { neutral: true }) })}>{record.type.title}</Tag>
          : '—',
    },
    tags: {
      title: 'Tags', key: 'tags', width: 300,
      render: (_: unknown, record: TicketRecord) =>
        record.tags?.length ? (
          <Flex gap={6} wrap="wrap">
            {record.tags.map((t) => (
              <Tag key={t.id}
                style={kanbanTagStyle({ ...(t.color ? { fillHex: t.color } : { neutral: true }), cursor: onFilterByTag ? 'pointer' : undefined })}
                title={onFilterByTag ? 'Filter by this tag' : undefined}
                onClick={onFilterByTag ? (e) => { e.stopPropagation(); onFilterByTag(t.id) } : undefined}
              >{t.name}</Tag>
            ))}
          </Flex>
        ) : '—',
    },
    due_date: {
      title: 'Due date', dataIndex: 'due_date', key: 'due_date', width: 200,
      render: (_: unknown, record: TicketRecord) =>
        record.due_date ? (
          <span style={{ fontWeight: 700, fontSize: 11, color: new Date(record.due_date) < new Date() && !isClosedLikeTicketStatus(record.status) ? '#ff4d4f' : '#8c8c8c' }}>
            {new Date(record.due_date).toLocaleDateString()}
          </span>
        ) : '—',
    },
    team: {
      title: 'Team', key: 'team', width: 160, ellipsis: true,
      render: (_: unknown, record: TicketRecord) =>
        record.team_name
          ? <Tag style={kanbanTagStyle({ fillHex: KANBAN_SEMANTIC_BLUE })}>{record.team_name}</Tag>
          : '—',
    },
    created_at: {
      title: 'Date created', dataIndex: 'created_at', key: 'created_at', width: 160,
      render: (_: unknown, record: TicketRecord) =>
        record.created_at ? (
          <span title={new Date(record.created_at).toLocaleString()} style={{ fontSize: 12, color: '#8c8c8c' }}>
            {new Date(record.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
            {' '}
            {new Date(record.created_at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
          </span>
        ) : '—',
    },
    last_activity: {
      title: 'Last activity', dataIndex: 'last_activity_at', key: 'last_activity', width: 160,
      render: (_: unknown, record: TicketRecord) =>
        record.last_activity_at ? (
          <span
            title={`${new Date(record.last_activity_at).toLocaleString()}. Last comment, change or tracked time by a person (automation and queue renumbering not counted).`}
            style={{ fontSize: 12 }}
          >
            {new Date(record.last_activity_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
            {' '}
            {new Date(record.last_activity_at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
          </span>
        ) : '—',
    },
    updated_at: {
      title: 'Last update', dataIndex: 'updated_at', key: 'updated_at', width: 160,
      render: (_: unknown, record: TicketRecord) =>
        record.updated_at ? (
          <span title={new Date(record.updated_at).toLocaleString()} style={{ fontSize: 12, color: '#8c8c8c' }}>
            {new Date(record.updated_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
            {' '}
            {new Date(record.updated_at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
          </span>
        ) : '—',
    },
    status: {
      title: 'Status', dataIndex: 'status', key: 'status',
      render: (status: string, record: TicketRecord) => {
        const col = allStatusColumns.find((c) => c.id === status)
        if (!col) return status
        return (
          <Tag
            style={kanbanTagStyle({ fillHex: col.color, cursor: onFilterByStatus ? 'pointer' : undefined })}
            title={onFilterByStatus ? 'Filter by this status' : undefined}
            onClick={onFilterByStatus ? (e) => { e.stopPropagation(); onFilterByStatus(record.status) } : undefined}
          >{col.title}</Tag>
        )
      },
    },
  }), [allStatusColumns, onFilterByCompany, onFilterByStatus, onFilterByTag])

  const colPopoverContent = (
    <div style={{ width: 200 }}>
      <div style={{ fontSize: 11, color: '#8c8c8c', marginBottom: 8, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>
        Drag to reorder · toggle to show/hide
      </div>
      {colConfig.order.map((key) => (
        <div
          key={key}
          draggable
          onDragStart={() => { dragKey.current = key }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => {
            if (!dragKey.current || dragKey.current === key) return
            const from = dragKey.current
            setColConfig((prev) => {
              const order = [...prev.order]
              const fi = order.indexOf(from)
              const ti = order.indexOf(key)
              if (fi < 0 || ti < 0) return prev
              order.splice(fi, 1)
              order.splice(ti, 0, from)
              const next = { ...prev, order }
              try { localStorage.setItem(LS_KEY, JSON.stringify(next)) } catch { /* ignore */ }
              return next
            })
            dragKey.current = null
          }}
          style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 2px', cursor: 'grab', userSelect: 'none' }}
        >
          <HolderOutlined style={{ color: '#bbb', fontSize: 13 }} />
          <span style={{ flex: 1, fontSize: 13 }}>{COL_LABELS[key]}</span>
          <Switch
            size="small"
            checked={!colConfig.hidden.includes(key)}
            onChange={() => toggleCol(key)}
          />
        </div>
      ))}
      <div style={{ borderTop: '1px solid #f0f0f0', marginTop: 8, paddingTop: 8 }}>
        <Button size="small" type="link" style={{ padding: 0, fontSize: 12 }}
          onClick={() => saveColConfig({ order: ALL_COL_KEYS.filter((k) => !isCustomer || k !== 'last_activity'), hidden: [] })}>
          Reset to default
        </Button>
      </div>
    </div>
  )

  return (
    <div style={{ width: '100%' }}>
      <Flex justify="space-between" align="center" style={{ padding: '0 24px 8px' }}>
        {bulkEnabled && (selectedIds.length > 0 || inSpamFolder || inTrashFolder) ? (
          <Flex align="center" wrap="wrap" gap={8}>
            {selectedIds.length > 0 ? (
              <span style={{ color: 'var(--ant-color-text-secondary, #8c8c8c)', fontSize: 13 }}>
                {selectedIds.length} selected
              </span>
            ) : (
              <span style={{ color: 'var(--ant-color-text-secondary, #8c8c8c)', fontSize: 13 }}>
                Tick tickets to move or delete them
              </span>
            )}
            {(inSpamFolder || inTrashFolder) && onSelectAllMatching && (serverPaging?.total ?? 0) > 0 ? (
              <Button type="link" size="small" loading={selectingAll} onClick={() => void selectEverything()}>
                Select all {serverPaging!.total > 500 ? 'first 500' : serverPaging!.total}
              </Button>
            ) : null}
            {selectedIds.length > 0 ? (
              <Button type="link" size="small" onClick={() => setSelectedRowKeys([])}>Clear selection</Button>
            ) : null}
            {selectedIds.length > 0 && !inSpamFolder && onBulkMoveToSpam ? (
              <Button type="default" icon={<WarningOutlined />} onClick={runBulkSpam}>Move to spam</Button>
            ) : null}
            {selectedIds.length > 0 && !inTrashFolder && onBulkMoveToTrash ? (
              <Button type="default" icon={<InboxOutlined />} onClick={runBulkTrash}>Move to trash</Button>
            ) : null}
            {selectedIds.length > 0 && inTrashFolder && onBulkDeletePermanently ? (
              <Button danger type="primary" icon={<DeleteOutlined />} onClick={runBulkPurge}>Delete permanently</Button>
            ) : null}
          </Flex>
        ) : <div />}
        <Popover
          content={colPopoverContent}
          trigger="click"
          open={colPopoverOpen}
          onOpenChange={setColPopoverOpen}
          placement="bottomRight"
        >
          <Button size="small" icon={<SettingOutlined />}>Columns</Button>
        </Popover>
      </Flex>
    <Table
      rowKey="id"
      dataSource={sortedTickets}
      scroll={{ x: 'max-content' }}
      style={{ width: '100%', paddingRight: 24, paddingLeft: 24 }}
      rowSelection={
        bulkEnabled
          ? {
              selectedRowKeys,
              onChange: (keys) => setSelectedRowKeys(keys),
              columnWidth: 40,
            }
          : undefined
      }
      loading={serverPaging ? loading : false}
      onChange={(_pagination, _filters, sorter, extra) => {
        if (!serverSort || extra.action !== 'sort') return
        const s = Array.isArray(sorter) ? sorter[0] : sorter
        const field = s?.columnKey ? SORTABLE_COLUMN_FIELDS[String(s.columnKey)] : undefined
        if (field && s.order) serverSort.onChange(field, s.order === 'ascend' ? 'asc' : 'desc')
      }}
      pagination={
        serverPaging
          ? {
              current: serverPaging.page,
              pageSize: serverPaging.pageSize,
              total: serverPaging.total,
              showSizeChanger: true,
              pageSizeOptions: ['10', '15', '20', '50', '100', '200'],
              showTotal: (t) => `Total ${t} tickets`,
              onChange: (page, ps) => serverPaging.onChange(ps !== serverPaging.pageSize ? 1 : page, ps),
            }
          : {
              current: effectivePagination.current,
              pageSize: effectivePagination.pageSize,
              total: sortedTickets.length,
              showSizeChanger: true,
              pageSizeOptions: ['10', '15', '20', '50', '100', '200'],
              showTotal: (t) => `Total ${t} tickets`,
              onChange: (page, ps) =>
                setPagination((prev) => ({ current: page, pageSize: ps ?? prev.pageSize })),
              onShowSizeChange: (_page, size) => setPagination({ current: 1, pageSize: size }),
            }
      }
      size="middle"
      columns={[
        withServerSort({ title: '#', dataIndex: 'id', key: 'id', width: 90, align: 'center' as const, render: (id: number) => <span style={{ color: '#8c8c8c', fontWeight: 500 }}>#{id}</span> }),
        withServerSort({
          title: 'Title', dataIndex: 'title', key: 'title', ellipsis: true,
          render: (title: string, record: TicketRecord) => (
            <a href={`/tickets/${record.id}`} target={isCustomer ? undefined : '_blank'} rel={isCustomer ? undefined : 'noopener noreferrer'} style={{ cursor: 'pointer', color: '#1677ff', padding: 0, height: 'auto', textDecoration: 'underline' }}>
              {record.has_unread_replies && <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', backgroundColor: '#ff4d4f', marginRight: 6, verticalAlign: 'middle' }} title="Unread replies" />}
              {title && title.length > 50 ? title.slice(0, 50) + '...' : title}
              {record.created_via === 'recurring' && <SyncOutlined title="Created by recurring ticket" style={{ fontSize: 11, color: '#722ed1', marginLeft: 6, verticalAlign: 'middle' }} />}
              {record.created_via === 'automation' && <RobotOutlined title="Created by automation" style={{ fontSize: 11, color: '#722ed1', marginLeft: 6, verticalAlign: 'middle' }} />}
              {!isCustomer && record.short_note && <div style={{ fontSize: 11, color: '#8c8c8c', marginTop: 2, lineHeight: 1.3 }}>{record.short_note}</div>}
            </a>
          ),
        }),
        ...colConfig.order
          .filter((k) => !colConfig.hidden.includes(k))
          .map((k) => withServerSort(allColDefs[k])),
        {
          title: '', key: 'actions', width: 80,
          render: (_: unknown, record: TicketRecord) => (
            <Space>
              <Tooltip title="Edit"><Button type="text" size="small" icon={<EditOutlined />} onClick={() => onEdit(record)} /></Tooltip>
              {canDeleteTicket ? (
                <Tooltip title="Move to trash">
                  <Button type="text" size="small" danger icon={<DeleteOutlined />}
                    onClick={() => Modal.confirm({ title: 'Move ticket to trash?', content: 'The ticket will be hidden from the main list. You can open Trash from the sidebar to review.', okText: 'Move to trash', okButtonProps: { danger: true }, cancelText: 'Cancel', onOk: () => onDelete(record.id) })}
                  />
                </Tooltip>
              ) : null}
            </Space>
          ),
        },
      ]}
    />
  </div>
)
}
