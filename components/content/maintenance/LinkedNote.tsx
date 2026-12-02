'use client'

import { useState } from 'react'

import PictureViewer from '@/components/content/maintenance/PictureViewer'
import { cleanPageTitle } from '@/lib/page-title'

const urlRe = /(https?:\/\/\S+)/

/**
 * A note as readable text. A line "Title: https://..." becomes the title as a link; a line that is only an address becomes `fallbackLabel`
 * (or the address when there is none). Words are never cut in the middle: only an address too long for the line may break.
 */
const imageRe = /\.(png|jpe?g|webp|gif)(\?.*)?$/i

/** With `preview`, the pictures among the links are also shown as small thumbnails under the note (click one to look closer). */
export default function LinkedNote({ text, fallbackLabel, preview = false }: { text: string; fallbackLabel?: string; preview?: boolean }) {
  const [viewer, setViewer] = useState<number | null>(null)
  const pictures = preview ? [...new Set(text.match(/https?:\/\/\S+/g) ?? [])].filter((u) => imageRe.test(u)) : []
  return (
    <>
      {text.split('\n').map((line, i) => {
        const m = /^(.*?):?\s*(https?:\/\/\S+)\s*$/.exec(line.trim())
        if (m) {
          const label = m[1].trim() ? cleanPageTitle(m[1]) : (fallbackLabel ?? m[2])
          return (
            <div key={i}>
              <a href={m[2]} target="_blank" rel="noopener noreferrer nofollow" style={{ overflowWrap: 'anywhere' }}>
                {label}
              </a>
            </div>
          )
        }
        return (
          <div key={i}>
            {line.split(urlRe).map((part, j) =>
              /^https?:\/\//.test(part) ? (
                <a key={j} href={part} target="_blank" rel="noopener noreferrer nofollow" style={{ overflowWrap: 'anywhere' }}>
                  {part}
                </a>
              ) : (
                <span key={j}>{part}</span>
              )
            )}
          </div>
        )
      })}
      {pictures.length > 0 ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
          {pictures.map((u, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={u} src={u} alt="" loading="lazy" onClick={() => setViewer(i)} style={{ width: 96, height: 64, objectFit: 'cover', objectPosition: 'top', borderRadius: 4, border: '1px solid #e5e7eb', cursor: 'zoom-in' }} />
          ))}
          <PictureViewer
            pictures={pictures.map((u) => ({ url: u, label: /mobile/i.test(u) ? 'Mobile' : 'Desktop', mobile: /mobile/i.test(u) }))}
            index={viewer}
            onIndex={setViewer}
            onClose={() => setViewer(null)}
          />
        </div>
      ) : null}
    </>
  )
}
