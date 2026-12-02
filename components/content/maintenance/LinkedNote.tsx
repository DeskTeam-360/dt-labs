'use client'

import { Image } from 'antd'

import { cleanPageTitle } from '@/lib/page-title'

const urlRe = /(https?:\/\/\S+)/

/**
 * A note as readable text. A line "Title: https://..." becomes the title as a link; a line that is only an address becomes `fallbackLabel`
 * (or the address when there is none). Words are never cut in the middle: only an address too long for the line may break.
 */
const imageRe = /\.(png|jpe?g|webp|gif)(\?.*)?$/i

/** With `preview`, the pictures among the links are also shown as small thumbnails under the note (click one to look closer). */
export default function LinkedNote({ text, fallbackLabel, preview = false }: { text: string; fallbackLabel?: string; preview?: boolean }) {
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
          <Image.PreviewGroup>
            {pictures.map((u) => (
              <Image key={u} src={u} alt="" width={96} height={64} style={{ objectFit: 'cover', objectPosition: 'top', borderRadius: 4, border: '1px solid #e5e7eb' }} />
            ))}
          </Image.PreviewGroup>
        </div>
      ) : null}
    </>
  )
}
