/**
 * Storage — client-side helpers only (browser → /api/upload, /api/storage/delete).
 *
 * Server-side code must call lib/storage-provider directly (see those API
 * routes) — never import this module from server code, since the upload/
 * delete implementations (e.g. lib/storage-local.ts) use Node builtins
 * (`fs/promises`) that cannot be bundled for the browser.
 */

import { getPublicUrl as getProviderPublicUrl } from '@/lib/storage-public-url'

/** The largest file the upload accepts (the server checks it too). */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

/** A message a person can act on, for a failed upload. */
function uploadErrorMessage(status: number, serverMessage: string | undefined, file: File): string {
  if (status === 413) return `The file is too large (${mb(file.size)}). The limit is ${mb(MAX_UPLOAD_BYTES)}.`
  if (status === 401 || status === 403) return 'Your session has ended. Sign in again and retry the upload.'
  if (serverMessage) return serverMessage
  if (status >= 500) return `The file storage did not accept the file (error ${status}). Try again in a moment.`
  return `Upload failed (error ${status}).`
}

export async function uploadFile(
  file: File,
  path: string
): Promise<{ url: string | null; error: string | null }> {
  if (file.size > MAX_UPLOAD_BYTES) {
    return { url: null, error: `The file is too large (${mb(file.size)}). The limit is ${mb(MAX_UPLOAD_BYTES)}.` }
  }
  if (file.size === 0) return { url: null, error: 'The file is empty.' }
  try {
    const formData = new FormData()
    formData.set('file', file)
    formData.set('path', path)
    const res = await fetch('/api/upload', {
      method: 'POST',
      credentials: 'include',
      body: formData,
    })
    const text = await res.text()
    let data: Record<string, unknown> = {}
    try { data = JSON.parse(text) } catch { /* non-JSON response */ }
    if (!res.ok) {
      console.error('[upload]', res.status, text.slice(0, 500))
      return { url: null, error: uploadErrorMessage(res.status, typeof data?.error === 'string' ? data.error : undefined, file) }
    }
    if (!data.url) return { url: null, error: 'The upload finished but no file address came back. Try again.' }
    return { url: data.url as string, error: null }
  } catch (error: unknown) {
    console.error('Failed to upload file:', error)
    // fetch throws on a dropped connection (and on a proxy that closes it for a too large body).
    return { url: null, error: 'The upload was interrupted. Check your connection and try again.' }
  }
}

export async function uploadAvatar(
  file: File,
  userId: string
): Promise<{ url: string | null; error: string | null }> {
  const fileExt = file.name.split('.').pop()
  const fileName = `${userId}-${Date.now()}.${fileExt}`
  const filePath = `avatars/${fileName}`
  return await uploadFile(file, filePath)
}

/** Sanitize filename for storage path (keep extension, safe name). */
function sanitizeFileName(name: string): string {
  const base = name.replace(/\.[^.]+$/, '') || 'file'
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : ''
  const safe = base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100)
  return ext ? `${safe}.${ext}` : safe
}

/** Sanitize company name for storage path. No company → non-company. */
function sanitizeCompanyName(name: string | undefined): string {
  const s = (name || '').trim()
  if (!s || s.toLowerCase() === 'unknown') return 'non-company'
  const safe = s.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80)
  return safe || 'non-company'
}

export type TicketFileFolder = 'attachments' | 'comments'

/**
 * Upload file for ticket attachment or comment.
 * Path pattern: tickets/company_name/#ticket_id/{attachments|comments}/{timestamp}_{filename}
 */
export async function uploadTicketFile(
  file: File,
  ticketId: string | number,
  folder: TicketFileFolder,
  companyName: string | undefined
): Promise<{ url: string | null; path: string | null; error: string | null }> {
  const company = sanitizeCompanyName(companyName)
  const idPart = `#${ticketId}`
  const unix = Math.floor(Date.now() / 1000)
  const safeName = sanitizeFileName(file.name)
  const filePath = `tickets/${company}/${idPart}/${folder}/${unix}_${safeName}`
  const result = await uploadFile(file, filePath)
  if (result.error || !result.url)
    return { url: null, path: null, error: result.error ?? null }
  return { url: result.url, path: filePath, error: null }
}

/**
 * Upload file for ticket when ticket not yet created (draft).
 * Path pattern: tickets/company_name/draft/{attachments|comments}/{timestamp}_{filename}
 */
export async function uploadTicketFileDraft(
  file: File,
  folder: TicketFileFolder,
  companyName?: string
): Promise<{ url: string | null; path: string | null; error: string | null }> {
  const company = sanitizeCompanyName(companyName)
  const unix = Math.floor(Date.now() / 1000)
  const safeName = sanitizeFileName(file.name)
  const filePath = `tickets/${company}/draft/${folder}/${unix}_${safeName}`
  const result = await uploadFile(file, filePath)
  if (result.error || !result.url)
    return { url: null, path: null, error: result.error ?? null }
  return { url: result.url, path: filePath, error: null }
}

/** Upload image for ticket/comment. Path: ticket/{ticketId}/{unixtime}.{ext}. Use 'draft' when ticketId not provided. */
export async function uploadTicketImage(
  file: File,
  ticketId?: string | number
): Promise<{ url: string | null; error: string | null }> {
  const id = ticketId != null ? String(ticketId) : 'draft'
  const ext = file.name.split('.').pop()?.toLowerCase() || 'png'
  const unix = Math.floor(Date.now() / 1000)
  const filePath = `ticket/${id}/${unix}.${ext}`
  return await uploadFile(file, filePath)
}

export async function deleteFile(path: string): Promise<boolean> {
  try {
    const res = await fetch('/api/storage/delete', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path }),
    })
    const data = await res.json().catch(() => ({}))
    return data?.success === true
  } catch (error) {
    console.error('Failed to delete file:', error)
    return false
  }
}

export function getPublicUrl(path: string): string {
  return getProviderPublicUrl(path)
}
