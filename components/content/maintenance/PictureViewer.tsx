'use client'

import { useEffect } from 'react'

export type ViewerPicture = { url: string; label: string; mobile?: boolean }

const barButton: React.CSSProperties = { background: 'rgba(255,255,255,.14)', color: '#fff', border: 0, borderRadius: 8, padding: '7px 14px', cursor: 'pointer', fontSize: 14 }

/**
 * A long screenshot opened at reading width and scrolled, not shrunk to fit the screen (same as the shared report page).
 * Previous / Next step through the list; Escape closes, arrow keys step.
 */
export default function PictureViewer({ pictures, index, onIndex, onClose }: { pictures: ViewerPicture[]; index: number | null; onIndex: (i: number) => void; onClose: () => void }) {
  const open = index !== null && pictures[index] !== undefined
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') onIndex(((index as number) + 1) % pictures.length)
      if (e.key === 'ArrowLeft') onIndex(((index as number) - 1 + pictures.length) % pictures.length)
    }
    window.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [open, index, pictures.length, onIndex, onClose])

  if (!open) return null
  const p = pictures[index as number]
  return (
    <div role="dialog" aria-modal="true" aria-label={p.label} onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'rgba(15, 18, 28, .92)', display: 'flex', flexDirection: 'column' }}>
      <div onClick={(e) => e.stopPropagation()} style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', padding: '10px 18px', color: '#fff', fontSize: 14 }}>
        <span>
          {p.label} <span style={{ opacity: 0.6 }}>({(index as number) + 1} of {pictures.length})</span>
        </span>
        <span style={{ display: 'flex', gap: 8 }}>
          {pictures.length > 1 ? (
            <>
              <button type="button" style={barButton} onClick={() => onIndex(((index as number) - 1 + pictures.length) % pictures.length)}>Previous</button>
              <button type="button" style={barButton} onClick={() => onIndex(((index as number) + 1) % pictures.length)}>Next</button>
            </>
          ) : null}
          <a href={p.url} target="_blank" rel="noopener noreferrer" style={{ ...barButton, textDecoration: 'none' }}>Open</a>
          <button type="button" style={barButton} onClick={onClose}>Close</button>
        </span>
      </div>
      <div style={{ flex: 1, overflow: 'auto', display: 'flex', justifyContent: 'center', padding: '0 12px 24px' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.url} alt={p.label} onClick={(e) => e.stopPropagation()} style={{ width: p.mobile ? 'min(100%, 460px)' : 'min(100%, 1400px)', height: 'auto', alignSelf: 'flex-start', background: '#fff', borderRadius: 6 }} />
      </div>
    </div>
  )
}
