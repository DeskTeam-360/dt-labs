'use client'

import { Alert, Card, Input, Space, Table, Tag, Typography } from 'antd'
import { useMemo, useState } from 'react'

import { MAINTENANCE_SOURCES } from '@/lib/maintenance-sources'

const { Text } = Typography

type Needs = 'WordPress Monitor' | 'Wordfence' | 'Crawl' | 'Outside lookup' | 'Gravity Forms' | 'Website address'

type Legend = { needs: Needs[]; how: string; problem?: string; empty?: string }

const NEEDS_COLOR: Record<Needs, string> = {
  'WordPress Monitor': 'purple',
  Wordfence: 'volcano',
  Crawl: 'blue',
  'Outside lookup': 'cyan',
  'Gravity Forms': 'gold',
  'Website address': 'default',
}

/** What each automatic source reads and when it says Done, a problem, or nothing (see fillAutoItems in lib/maintenance-report.ts). */
const LEGEND: Record<string, Legend> = {
  ssl: { needs: ['WordPress Monitor', 'Website address'], how: 'Reads the certificate (from the monitor, or by opening the address). Done when HTTPS works and the certificate has not expired; the note gives the expiry date.', problem: 'No HTTPS or an expired certificate.' },
  plugin_updates: { needs: ['WordPress Monitor'], how: 'Done when no plugin has an update waiting.', problem: 'Lists each plugin that is not updated, with its version and the new version.', empty: 'The site is not reporting to WordPress Monitor.' },
  malware: { needs: ['WordPress Monitor', 'Wordfence'], how: 'Done when Wordfence has no open issue.', problem: 'Counts the open issues and lists the most serious ones with their level (stays inside the team).', empty: 'Wordfence is not reporting for the site.' },
  broken_links: { needs: ['Crawl'], how: 'Done when the latest crawl found no broken page.', problem: 'Gives the number of broken pages.', empty: 'No crawl yet, or the latest crawl is too old: crawl again.' },
  broken_images: { needs: ['Crawl'], how: 'Done when every image the crawl looked at loads.', problem: 'Lists images that do not load, with their error.', empty: 'No crawl yet, or the crawl did not look at images: crawl again.' },
  ada_basic: { needs: ['Website address'], how: 'Scans the homepage and sample pages with axe-core. Done when there is no critical or serious issue; the note counts all levels and compares with the last scan.', problem: 'Critical or serious issues found; the most common are listed.', empty: 'The scan could not run. It finds only part of the accessibility problems and is not a statement of legal compliance.' },
  pagespeed: { needs: ['Outside lookup', 'Website address'], how: 'Measures mobile and desktop with Google PageSpeed. Judged on the mobile score against the target; the note shows both scores, the change since last time and LCP, CLS and TBT.', problem: 'Mobile score below the target.', empty: 'PageSpeed could not be measured. The score varies a little between measurements.' },
  email_auth: { needs: ['Outside lookup', 'Website address'], how: 'Looks up the domain’s DNS. Done when SPF is a single, strict record and DMARC exists. DKIM is reported but never fails the item (ask the mail provider if it is not found).', problem: 'No SPF, more than one SPF record, an SPF that allows anyone, or no DMARC; the note says what to fix.' },
  admin_review: { needs: ['WordPress Monitor'], how: 'Reviews the administrators. Done when all have 2FA and logged in within 180 days.', problem: 'Lists administrators without 2FA, and those with no login for over 180 days.', empty: 'The site does not report its administrators, or 2FA cannot be read (it needs Wordfence Login Security or the Two Factor plugin): check by hand.' },
  update_log: { needs: ['WordPress Monitor', 'Crawl'], how: 'Compares the site now with the snapshot kept at the crawl: WordPress, PHP, plugins and themes (versions, new, removed). Always Done; the note is the log.', empty: 'No crawl yet, no earlier snapshot with versions to compare with (the log starts from the next crawl), or the plugin on the site cannot list installed plugins yet: update it.' },
  php_eol: { needs: ['WordPress Monitor'], how: 'Done when the PHP version still gets security fixes; the note gives the end date.', problem: 'PHP no longer supported, or about to stop (days left): ask the host to move the site.', empty: 'The site does not report its PHP version.' },
  domain_expiry: { needs: ['Outside lookup', 'Website address'], how: 'Reads the expiry date from the registry. Done when it is further away than the warning period.', problem: 'Expires soon or has expired: renew it.', empty: 'The date could not be read: check with the registrar.' },
  spam_comments: { needs: ['WordPress Monitor'], how: 'Done when no spam comment is waiting.', problem: 'Gives the number of spam comments to remove.', empty: 'The site does not report comments.' },
  spam_forms: { needs: ['WordPress Monitor', 'Gravity Forms'], how: 'Counts entries waiting in Gravity Forms. Only “nothing waiting” is Done. Otherwise it sets Need check with the counts, because a person must judge whether entries are fake. N/A when Gravity Forms is not used.', empty: 'The site is not reporting to WordPress Monitor.' },
  uploads_code_exec: { needs: ['WordPress Monitor', 'Wordfence'], how: 'Done when code execution in the Uploads directory is off.', problem: 'Still allowed: turn it off in Wordfence, All Options.', empty: 'Wordfence is not reporting, or the plugin on the site is too old to read the setting.' },
  file_manager: { needs: ['WordPress Monitor'], how: 'Done when no File Manager plugin is installed.', problem: 'Lists the File Manager plugin still installed (and whether active).', empty: 'The plugin on the site cannot list installed plugins yet: update it.' },
  gravatar_off: { needs: ['WordPress Monitor'], how: 'Done when avatars (Gravatar) are off.', problem: 'Avatars are still shown: turn them off in Settings, Discussion.', empty: 'The plugin on the site cannot read this setting yet: update it.' },
  dummy_user: { needs: ['WordPress Monitor'], how: 'A warning only. Done when no administrator looks like a leftover test account (names like admin, test, demo, temp, or test e-mail domains).', problem: 'Lists the administrators to check; a person decides whether they are real.', empty: 'The site does not report its administrators.' },
  domain_www: { needs: ['Website address'], how: 'Checks that the domain with and without www goes to the same place.' },
  domain_https: { needs: ['Website address'], how: 'Checks that the domain with and without https goes to the same place.' },
  shot_home_desktop: { needs: ['Crawl'], how: 'Attaches the homepage picture (desktop) from the latest crawl and sets Need check: a person looks at it.', empty: 'The crawl did not take it: crawl with pictures.' },
  shot_home_mobile: { needs: ['Crawl'], how: 'Attaches the homepage picture (mobile) from the latest crawl and sets Need check.', empty: 'The crawl did not take it: crawl with pictures.' },
  shot_inner_desktop: { needs: ['Crawl'], how: 'Attaches up to 3 inner page pictures (desktop) from the latest crawl and sets Need check.', empty: 'The crawl did not take them: crawl with pictures.' },
  shot_inner_mobile: { needs: ['Crawl'], how: 'Attaches up to 3 inner page pictures (mobile) from the latest crawl and sets Need check.', empty: 'The crawl did not take them: crawl with pictures.' },
}

type Row = { value: string; label: string } & Legend

/** A legend of the automatic sources a template item can use: what each reads, when it says Done, a problem, or stays empty. */
export default function MaintenanceSourcesLegend() {
  const [q, setQ] = useState('')
  const rows: Row[] = useMemo(() => MAINTENANCE_SOURCES.map((s) => ({ ...s, ...(LEGEND[s.value] ?? { needs: [], how: '' }) })), [])
  const shown = rows.filter((r) => !q.trim() || `${r.label} ${r.how} ${r.needs.join(' ')}`.toLowerCase().includes(q.trim().toLowerCase()))

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <Alert
        type="info"
        showIcon
        title="How an automatic item gets its answer"
        description={
          <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
            <li><b>First status option</b> (for example Done) is set when the check passes. The <b>second option</b> (for example Not Done) is set when it finds a problem. If an item has one option, that one is used for both.</li>
            <li><b>Need check</b> means the system filled in the facts or pictures but a person must still look.</li>
            <li><b>Empty</b> means the system could not tell (the site is not reporting, no crawl yet). The note says why.</li>
            <li>An item a person has already edited in a report is never overwritten. Pick the source in a template item under <i>Automatic source</i>; leave it empty for a manual check.</li>
          </ul>
        }
      />
      <Input.Search allowClear placeholder="Search a source" style={{ maxWidth: 320 }} onChange={(e) => setQ(e.target.value)} />
      <Card size="small" styles={{ body: { padding: 0 } }}>
        <Table
          rowKey="value"
          size="small"
          dataSource={shown}
          pagination={false}
          scroll={{ x: 'max-content' }}
          columns={[
            { title: 'Source', width: 260, render: (_: unknown, r: Row) => <div><b>{r.label}</b><div><Text type="secondary" code style={{ fontSize: 11 }}>{r.value}</Text></div></div> },
            { title: 'Needs', width: 200, render: (_: unknown, r: Row) => r.needs.map((n) => <Tag key={n} color={NEEDS_COLOR[n]} style={{ marginBottom: 4 }}>{n}</Tag>) },
            { title: 'How it decides', render: (_: unknown, r: Row) => <div style={{ minWidth: 320, maxWidth: 520 }}>{r.how}</div> },
            { title: 'When there is a problem', render: (_: unknown, r: Row) => <div style={{ minWidth: 220, maxWidth: 360 }}>{r.problem ?? <Text type="secondary">-</Text>}</div> },
            { title: 'Stays empty when', render: (_: unknown, r: Row) => <div style={{ minWidth: 220, maxWidth: 360 }}>{r.empty ?? <Text type="secondary">-</Text>}</div> },
          ]}
        />
      </Card>
    </Space>
  )
}
