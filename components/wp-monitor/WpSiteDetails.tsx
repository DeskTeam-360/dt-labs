'use client'

import { Descriptions, Space, Tag, Typography } from 'antd'

import { wfSeverityLabel,type WpFacts, type WpHealthLevel, type WpProblem } from '@/lib/wp-health'

const { Text } = Typography

export type WpSiteSummary = { id: string; site_url: string; registered_to_company?: boolean; health: WpHealthLevel; problems: WpProblem[]; facts: WpFacts }

export const HEALTH_COLOR: Record<WpHealthLevel, string> = { red: 'red', yellow: 'gold', green: 'green' }
export const HEALTH_LABEL: Record<WpHealthLevel, string> = { red: 'Needs action', yellow: 'Check', green: 'Healthy' }

export const fmtDate = (v: string | null) =>
  v ? new Date(v).toLocaleString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'

/** What the monitoring plugin last reported about a site: the problems found, then the facts. */
export default function WpSiteDetails({ wp }: { wp: Pick<WpSiteSummary, 'site_url' | 'facts' | 'registered_to_company'> & { problems: { level: string; text: string }[] } }) {
  const f = wp.facts
  return (
    <Space orientation="vertical" size="small" style={{ width: '100%' }}>
      {wp.problems.length > 0 ? (
        <Space wrap>
          {wp.problems.map((p) => (
            <Tag key={p.text} color={p.level === 'red' ? 'red' : p.level === 'yellow' ? 'gold' : 'default'} style={{ margin: 0 }}>{p.text}</Tag>
          ))}
        </Space>
      ) : (
        <Text type="secondary">Nothing needs attention.</Text>
      )}
      <Descriptions size="small" column={{ xs: 1, md: 2, xl: 3 }} bordered>
        <Descriptions.Item label="WordPress">{f.wp_version ?? '—'}</Descriptions.Item>
        <Descriptions.Item label="PHP">{f.php_version ?? '—'}</Descriptions.Item>
        <Descriptions.Item label="Updates pending">
          {f.core_update_available ? `Core${f.core_latest ? ` → ${f.core_latest}` : ''}, ` : ''}
          {f.plugin_updates} plugin{f.plugin_updates === 1 ? '' : 's'}, {f.theme_updates} theme{f.theme_updates === 1 ? '' : 's'}
        </Descriptions.Item>
        <Descriptions.Item label="SSL">
          {!f.ssl.https ? 'Not https' : f.ssl.error ? `Could not check (${f.ssl.error})` : f.ssl.expired ? 'Expired' : f.ssl.days_left !== null ? `${f.ssl.days_left} days left (${fmtDate(f.ssl.valid_to)})` : '—'}
        </Descriptions.Item>
        <Descriptions.Item label="Last backup">
          {!f.backup.installed ? 'UpdraftPlus not installed' : `${fmtDate(f.backup.last_time)}${f.backup.last_success === false ? ' (failed)' : f.backup.last_success ? ' (ok)' : ''}`}
        </Descriptions.Item>
        <Descriptions.Item label="Failed logins (24h)">{f.failed_logins_24h ?? (f.wordfence.active ? 'n/a (Wordfence login table not found)' : 'n/a (needs Wordfence)')}</Descriptions.Item>
        <Descriptions.Item label="Wordfence open issues">
          {!f.wordfence.active
            ? 'Not installed'
            : f.wordfence.open_issues !== null
              ? (
                <span>
                  {f.wordfence.open_issues}
                  {f.wordfence.status_counts && Object.keys(f.wordfence.status_counts).length > 0 ? (
                    <Text type="secondary" style={{ fontSize: 12 }}> (in the database: {Object.entries(f.wordfence.status_counts).map(([s, n]) => `${s} ${n}`).join(', ')}{f.wordfence.pending_issues ? `, pending ${f.wordfence.pending_issues}` : ''})</Text>
                  ) : null}
                  {f.wordfence.issues_debug ? (
                    <div>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        read table {f.wordfence.issues_debug.table ?? '?'} (site prefix {f.wordfence.issues_debug.prefix ?? '?'}); tables like it: {Object.entries(f.wordfence.issues_debug.candidates).map(([t, n]) => `${t} ${n} rows`).join(', ') || 'none'}
                      </Text>
                    </div>
                  ) : null}
                </span>
              )
              : f.wordfence.tables === null
                ? `Active${f.wordfence.version ? ` (${f.wordfence.version})` : ''}, but the plugin on the site is too old to read it. Update the DeskTeam360 Monitor plugin.`
                : `Active${f.wordfence.version ? ` (${f.wordfence.version})` : ''}, but its scan table was not found. Tables seen: ${f.wordfence.tables.length ? f.wordfence.tables.slice(0, 6).join(', ') : 'none'}`}
        </Descriptions.Item>
        <Descriptions.Item label="Last report">
          {fmtDate(f.last_seen_at)}
          <Text type="secondary" style={{ fontSize: 12 }}> · plugin {f.plugin_version ?? 'older than 0.3.2'}</Text>
        </Descriptions.Item>
        <Descriptions.Item label="Registered address">{wp.site_url}</Descriptions.Item>
      </Descriptions>
      {f.plugin_update_list.length + f.theme_update_list.length > 0 ? (
        <div>
          <Text strong>Updates available</Text>
          <ul style={{ margin: '4px 0 0', paddingLeft: 20 }}>
            {[...f.plugin_update_list.map((u) => ({ ...u, kind: 'Plugin' })), ...f.theme_update_list.map((u) => ({ ...u, kind: 'Theme' }))].map((u) => (
              <li key={`${u.kind}-${u.name}`}>
                {u.name} <Text type="secondary">({u.kind}) {u.version ?? '?'} → {u.new_version ?? '?'}</Text>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {f.wordfence.issues.length > 0 ? (
        <div>
          <Text strong>Wordfence issues</Text>
          <ul style={{ margin: '4px 0 0', paddingLeft: 20 }}>
            {[...f.wordfence.issues].sort((a, b) => a.severity - b.severity).map((i, idx) => {
              const label = wfSeverityLabel(i.severity)
              return (
                <li key={idx}>
                  <Tag color={label === 'Critical' ? 'red' : label === 'High' ? 'volcano' : label === 'Medium' ? 'gold' : 'default'} style={{ marginRight: 6 }}>{label}</Tag>
                  {i.message}
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}
      {wp.registered_to_company === false ? <Text type="secondary" style={{ fontSize: 12 }}>This site is matched by its address; it is not yet linked to this company.</Text> : null}
    </Space>
  )
}
