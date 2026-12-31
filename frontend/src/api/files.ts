//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { track } from '../lib/analytics'
import { api, ApiError, GENERIC_ERROR } from '../lib/api'
import { getLedger } from './ledger'
import type { StoredFile } from './types'

/** The biggest file the server takes: 50 MB. */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024

/** The kinds of file the server takes. */
export const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'application/pdf']

/** The same kinds, written for the `accept` of a file input. */
export const UPLOAD_ACCEPT = UPLOAD_TYPES.join(',')

/** The file endings of those kinds, for a file the browser could not name the kind of. */
const UPLOAD_ENDINGS = /\.(jpe?g|png|gif|pdf)$/i

/** Options for an upload. */
export interface UploadOptions {
  /** Attaches the file to this entry right away, without saving the entry again. */
  ledgerId?: number
  signal?: AbortSignal
}

/**
 * Says why a file cannot be uploaded, or nothing when it can. Checking here saves sending up to 50 MB
 * only to be refused.
 */
export function uploadProblem(file: File): string | null {
  const known = file.type ? UPLOAD_TYPES.includes(file.type.toLowerCase()) : UPLOAD_ENDINGS.test(file.name)
  if (!known) return 'Only JPEG, PNG, GIF and PDF files can be uploaded.'
  if (file.size === 0) return 'This file is empty.'
  if (file.size > MAX_UPLOAD_BYTES) return 'This file is larger than 50 MB. Please choose a smaller one.'
  return null
}

/**
 * Uploads a receipt or other file and returns it as stored. A file that cannot be taken is refused
 * before anything is sent, with the reason under the `file` field as the server's own refusals have it.
 */
export async function uploadFile(file: File, { ledgerId, signal }: UploadOptions = {}): Promise<StoredFile> {
  const problem = uploadProblem(file)
  if (problem) throw new ApiError(400, problem, { file: problem })
  const form = new FormData()
  form.append('file', file)
  if (ledgerId) form.append('ledger_id', String(ledgerId))
  let stored: StoredFile
  try {
    stored = await api.post<StoredFile>('/files', form, { signal })
  } catch (error) {
    // The one refusal the server writes in a way that cannot be read is an entry it could not find.
    if (ledgerId && error instanceof ApiError && error.status === 400 && error.message === GENERIC_ERROR) {
      const message = 'The file was uploaded, but its entry could not be found.'
      throw new ApiError(400, message, { file: message })
    }
    throw error
  }
  track('file-upload')
  return stored
}

/**
 * Gets a fresh link for a file on an entry, by reading the entry again. A file's links stop working
 * five minutes after they were made, so call this right before opening or downloading one.
 */
export async function freshLedgerFile(ledgerId: number, fileId: number): Promise<StoredFile> {
  const entry = await getLedger(ledgerId)
  const file = entry.files.find((item) => item.id === fileId)
  if (!file) throw new ApiError(404, 'This file is no longer attached to the entry.')
  return file
}
