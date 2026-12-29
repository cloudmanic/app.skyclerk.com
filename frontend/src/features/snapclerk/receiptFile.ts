//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { UPLOAD_ACCEPT, uploadProblem } from '../../api/files'

/** What the file picker offers. The endings are named too, for systems that do not know a file's kind. */
export const FILE_ACCEPT = `.jpg,.jpeg,.png,.gif,.pdf,${UPLOAD_ACCEPT}`

/** The rule in words, for under the buttons. */
export const FILE_RULE = 'JPEG, PNG, GIF or PDF, up to 50 MB each.'

/** The parts of a browser file the checks read. */
export type FileFacts = Pick<File, 'name' | 'type' | 'size'> & { lastModified?: number }

/** A file that was not taken, and why. */
export interface Refusal {
  name: string
  reason: string
}

/**
 * Says whether a file is a PDF, which has no picture to preview. The end of the name decides when the
 * browser gives no kind.
 */
export function isPdf(file: Pick<File, 'name' | 'type'>): boolean {
  const type = file.type.trim().toLowerCase()
  return type ? type === 'application/pdf' : /\.pdf$/i.test(file.name)
}

/**
 * Identifies a file by what the browser tells about it, so the same file picked twice is seen as one.
 */
export function fileIdentity(file: FileFacts): string {
  return `${file.name}|${file.size}|${file.lastModified ?? 0}`
}

/**
 * Splits picked files into those to send and those refused, each with its reason. Checking before the
 * upload saves the user a long wait for a file the server would turn down. A file that is already
 * waiting is refused too, because sending it twice would make two receipts.
 */
export function sortFiles<Item extends FileFacts>(picked: Item[], waiting: FileFacts[] = []): { taken: Item[]; refused: Refusal[] } {
  const seen = new Set(waiting.map(fileIdentity))
  const taken: Item[] = []
  const refused: Refusal[] = []
  for (const file of picked) {
    const reason = uploadProblem(file as FileFacts as File) ?? (seen.has(fileIdentity(file)) ? 'It is already in the list.' : null)
    if (reason) {
      refused.push({ name: file.name || 'A file without a name', reason })
      continue
    }
    seen.add(fileIdentity(file))
    taken.push(file)
  }
  return { taken, refused }
}

/**
 * Writes a size the way people say it: "240 KB", "1.8 MB". A file with anything in it is at least "1 KB",
 * because "0 KB" reads as an empty file.
 */
export function formatBytes(bytes: number): string {
  const size = Number.isFinite(bytes) && bytes > 0 ? bytes : 0
  const kilobytes = size === 0 ? 0 : Math.max(1, Math.round(size / 1024))
  if (kilobytes < 1024) return `${kilobytes} KB`
  const megabytes = size / (1024 * 1024)
  return `${megabytes < 10 ? megabytes.toFixed(1) : Math.round(megabytes)} MB`
}

/**
 * The quiet line under a file's name, such as "Photo · 240 KB" or "PDF · 1.8 MB".
 */
export function fileSummary(file: FileFacts): string {
  return `${isPdf(file) ? 'PDF' : 'Photo'} · ${formatBytes(file.size)}`
}
