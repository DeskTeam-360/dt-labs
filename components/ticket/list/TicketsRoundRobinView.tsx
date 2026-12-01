'use client'

import { DeleteOutlined, EditOutlined, MoreOutlined } from '@ant-design/icons'
import { Button, Dropdown, Flex, Modal, Table, Tooltip, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

import type { CompanyTimeStat } from '@/app/api/tickets/company-time-stats/route'
import type { TicketTrackerStat } from '@/app/api/tickets/ticket-time-stats/route'
import CompanyCategoryBadges from '@/components/common/CompanyCategoryBadges'
import { formatDuration } from '@/lib/format-duration'

import type { StatusColumn, TicketRecord } from './types'
import { DEFAULT_ALL_STATUS_COLUMNS, sortTickets, TICKETS_LIST_SORT_BY, TICKETS_LIST_SORT_ORDER } from './types'

interface RoundRobinRow {
  key: string
  companyName: string
  /** The company's category badges (staff only; the API sends none to customers). */
  categories?: { id: string; title: string; sign: string; color: string }[]
  company: string
  tickets: TicketRecord[]
}

function fmtSeconds(s: number): string {
  return formatDuration(s)
}

interface TicketsRoundRobinViewProps {
  tickets: TicketRecord[]
  statusColumns?: StatusColumn[]
  onEdit?: (ticket: TicketRecord) => void
  onDelete?: (id: number) => void
  canDeleteTicket?: boolean
}

function getStatusColor(status: string, columns: StatusColumn[]): string {
  const col = columns.find((c) => c.id === status)
  return col?.color ?? '#d9d9d9'
}

export default function TicketsRoundRobinView({
  tickets,
  statusColumns = DEFAULT_ALL_STATUS_COLUMNS,
  onEdit,
  onDelete,
  canDeleteTicket = false,
}: TicketsRoundRobinViewProps) {
  const router = useRouter()
  const [companyStats, setCompanyStats] = useState<Map<string, CompanyTimeStat>>(new Map())
  const [ticketStats, setTicketStats] = useState<Map<number, TicketTrackerStat>>(new Map())

  // Group tickets by company
  const byCompany = new Map<string, TicketRecord[]>()
  for (const t of tickets) {
    const key = t.company_id ?? '__no_company__'
    if (!byCompany.has(key)) byCompany.set(key, [])
    byCompany.get(key)!.push(t)
  }

  /** Same as list/kanban: Priority up within one company, with tie-break id. */
  for (const [cid, arr] of byCompany) {
    byCompany.set(cid, sortTickets(arr, TICKETS_LIST_SORT_BY, TICKETS_LIST_SORT_ORDER))
  }

  // Companies follow their manual "Display order" (1 first); unnumbered ones come after, by name.
  const companyMeta = new Map<string, { order: number; name: string }>()
  for (const [cid, arr] of byCompany) {
    const c = arr[0]?.company
    companyMeta.set(cid, { order: c?.display_order ?? Number.MAX_SAFE_INTEGER, name: c?.name ?? '' })
  }
  const companyIds = Array.from(byCompany.keys()).sort((a, b) => {
    if (a === '__no_company__') return 1
    if (b === '__no_company__') return -1
    const ma = companyMeta.get(a)!
    const mb = companyMeta.get(b)!
    if (ma.order !== mb.order) return ma.order - mb.order
    return ma.name.localeCompare(mb.name) || a.localeCompare(b)
  })
  const maxSlots = Math.max(1, ...Array.from(byCompany.values()).map((a) => a.length))

  const realCompanyIds = companyIds.filter((id) => id !== '__no_company__')

  useEffect(() => {
    if (realCompanyIds.length === 0) return
    const ids = realCompanyIds.join(',')
    fetch(`/api/tickets/company-time-stats?company_ids=${ids}`)
      .then((r) => r.json())
      .then((data: CompanyTimeStat[]) => {
        const map = new Map<string, CompanyTimeStat>()
        for (const s of data) map.set(s.company_id, s)
        setCompanyStats(map)
      })
      .catch(() => {})

    const allTicketIds = tickets.map((t) => t.id).join(',')
    if (allTicketIds) {
      fetch(`/api/tickets/ticket-time-stats?ticket_ids=${allTicketIds}`)
        .then((r) => r.json())
        .then((data: TicketTrackerStat[]) => {
          const map = new Map<number, TicketTrackerStat>()
          for (const s of data) map.set(s.ticket_id, s)
          setTicketStats(map)
        })
        .catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tickets])

  const columns: ColumnsType<RoundRobinRow> = [
    {
      title: 'Company',
      dataIndex: 'company',
      key: 'company',
      fixed: 'left',
      width: 240,
      render: (_, row) => {
        const stat = companyStats.get(row.company)
        const amName = stat?.active_manager_name ?? null
        return (
          <div>
            <Typography.Text strong style={{ whiteSpace: 'nowrap' }}>
              {row.companyName}
              {stat && stat.active_time_hours > 0 && (
                <span style={{ fontWeight: 400, color: 'var(--ant-color-text-secondary, #8c8c8c)', marginLeft: 4 }}>
                  ({stat.active_time_hours})
                </span>
              )}
            </Typography.Text>
            <CompanyCategoryBadges categories={row.categories} />
            {stat && (
              <div style={{ fontSize: 11, color: 'var(--ant-color-text-secondary, #8c8c8c)', marginTop: 2 }}>
                <div>Spend in a day: {fmtSeconds(stat.today_seconds)}</div>
                <div>Spend in a week: {fmtSeconds(stat.week_seconds)}</div>
                <div>AM: {amName ?? 'NA'}</div>
              </div>
            )}
          </div>
        )
      },
    },
    ...Array.from({ length: maxSlots }, (_, i) => ({
      title: `Ticket ${i + 1}`,
      key: `slot${i}`,
      width: 140,
      align: 'center' as const,
      render: (_: unknown, row: RoundRobinRow) => {
        const ticket = row.tickets[i]
        if (!ticket) return null
        const bgColor = getStatusColor(ticket.status, statusColumns)
        const textColor = ticket.type?.color ?? '#000'
        const tStat = ticketStats.get(ticket.id)
        const tooltipContent = (
          <div style={{ fontSize: 12, lineHeight: 1.6 }}>
            <div>⏱ Today: <strong>{tStat && tStat.today_seconds > 0 ? fmtSeconds(tStat.today_seconds) : '—'}</strong></div>
            <div style={{ color: '#aaa' }}>⏱ Yesterday: {tStat && tStat.yesterday_seconds > 0 ? fmtSeconds(tStat.yesterday_seconds) : '—'}</div>
            {tStat && tStat.active_trackers.length > 0 ? (
              <div style={{ marginTop: 4 }}>
                🟢 Active now:
                {tStat.active_trackers.map((a, idx) => (
                  <div key={idx} style={{ paddingLeft: 8 }}>• {a.user_name}</div>
                ))}
              </div>
            ) : (
              <div style={{ color: '#aaa', marginTop: 2 }}>No active tracker</div>
            )}
          </div>
        )
        return (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', }}>
            <Flex align="center" gap={4} justify="center" style={{ width: '100%' }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <Tooltip title={tooltipContent} placement="top" mouseEnterDelay={0.3}>
              <a
                href={`/tickets/${ticket.id}`}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-block',
                  textDecoration: 'none',
                  backgroundColor: bgColor,
                  color: textColor,
                  padding: '4px 8px',
                  borderRadius: 40,
                  cursor: 'pointer',
                  margin: 0,
                  maxWidth: 100,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  fontSize: 12,
                  flex: 1,
                  minWidth: 100,
                }}
              >
                #{ticket.id}
              </a>
              </Tooltip>
              <p style={{ fontSize: 9, margin: 0, padding: 0 }}>
              {ticket.short_note}
            </p>
              </div>
              <Dropdown
                menu={{
                  items: [
                    { key: 'edit', label: 'Edit', icon: <EditOutlined />, onClick: () => onEdit?.(ticket) },
                    ...(canDeleteTicket
                      ? [
                          {
                            key: 'delete',
                            label: 'Move to trash',
                            icon: <DeleteOutlined />,
                            danger: true,
                            onClick: () => {
                              Modal.confirm({
                                title: 'Move ticket to trash?',
                                content: 'The ticket will be hidden from the main list. Open Trash from the sidebar to review.',
                                okText: 'Move to trash',
                                okButtonProps: { danger: true },
                                cancelText: 'Cancel',
                                onOk: () => onDelete?.(ticket.id),
                              })
                            },
                          },
                        ]
                      : []),
                  ],
                }}
                trigger={['click']}
              >
                <Button
                  type="text"
                  size="small"
                  icon={<MoreOutlined />}
                  onClick={(e) => e.stopPropagation()}
                  style={{ padding: 4, height: 28 }}
                />
              </Dropdown>
            </Flex>
            
          </div>
        )
      },
    })),
  ]

  const dataSource: RoundRobinRow[] = (companyIds as string[]).map((cid) => {
    const companyTickets = byCompany.get(cid)!
    const first = companyTickets[0]
    const companyName: string =
      cid === '__no_company__' ? 'No Company' : (first?.company?.name ?? cid)
    return {
      key: String(cid),
      companyName,
      categories: first?.company?.categories,
      company: String(cid),
      tickets: companyTickets,
    }
  })

  return (
    <div style={{ padding: 24, overflowX: 'auto' }}>
      <Table
        dataSource={dataSource}
        columns={columns}
        pagination={false}
        size="small"
        scroll={{ x: 'max-content' }}
        bordered
      />
    </div>
  )
}
