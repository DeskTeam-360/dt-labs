'use client'

import { Card, Table, Tag, Typography } from 'antd'

const { Text } = Typography

export type BrokenImageRow = { url: string; status: number | null; error: string | null; pages: string[] }

/** The images of the crawled pages that did not load, and the pages that show them. */
export default function CrawlBrokenImages({ images, checked }: { images: BrokenImageRow[] | null; checked: number | null }) {
  if (checked === null || checked === undefined) {
    return (
      <Card size="small" style={{ marginBottom: 12 }}>
        <Text type="secondary">This crawl did not look at the images. Crawl again to check them.</Text>
      </Card>
    )
  }
  const list = images ?? []
  return (
    <Card size="small" style={{ marginBottom: 12 }} title={`Broken images (${list.length} of ${checked} checked)`}>
      {list.length === 0 ? (
        <Text type="secondary">All the images that were looked at load.</Text>
      ) : (
        <Table
          size="small"
          rowKey="url"
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          dataSource={list}
          columns={[
            { title: 'Image', dataIndex: 'url', render: (u: string) => <a href={u} target="_blank" rel="noopener noreferrer" style={{ wordBreak: 'break-all' }}>{u}</a> },
            { title: 'Result', width: 140, render: (_: unknown, r: BrokenImageRow) => <Tag color="red">{r.status ?? r.error ?? 'failed'}</Tag> },
            {
              title: 'Shown on',
              render: (_: unknown, r: BrokenImageRow) => (
                <div>
                  {r.pages.slice(0, 3).map((p) => (
                    <div key={p}><a href={p} target="_blank" rel="noopener noreferrer" style={{ wordBreak: 'break-all' }}>{p}</a></div>
                  ))}
                  {r.pages.length > 3 ? <Text type="secondary">and {r.pages.length - 3} more</Text> : null}
                </div>
              ),
            },
          ]}
        />
      )}
    </Card>
  )
}
