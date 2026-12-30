//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useCallback, useEffect, useReducer, useRef } from 'react'
import { uploadFile } from '../../api/files'
import type { StoredFile } from '../../api/types'
import { ApiError, errorMessage, fieldError } from '../../lib/api'
import { acceptedFile, isPdf, pickedFiles, savedItems, uploadsReducer, type UploadItem } from './uploads'

/** The files of the entry in the editor and what can be done with them. */
export interface Uploads {
  items: UploadItem[]
  /** Takes files from a pick or a drop and starts sending them. */
  add: (files: FileList | File[] | null) => void
  /** Takes a file off the entry. One that is on its way is stopped. */
  remove: (key: string) => void
  /** Sends a failed file again. */
  retry: (key: string) => void
}

/**
 * Says whether sending the same file again could work. A file the server looked at and refused will be
 * refused again; a lost connection or a server fault may pass.
 */
function canRetry(error: unknown): boolean {
  return !(error instanceof ApiError && error.status >= 400 && error.status < 500)
}

/**
 * Holds the files of the entry in the editor and sends new ones to the server, one after the other, so a
 * slow connection is not asked to carry several receipts at once. `stored` is what the entry has already.
 */
export function useUploads(stored: StoredFile[]): Uploads {
  const [items, dispatch] = useReducer(uploadsReducer, stored, savedItems)
  const sources = useRef(new Map<string, { file: File; preview?: string }>())
  const stops = useRef(new Map<string, AbortController>())
  const nextKey = useRef(1)

  // The next waiting file is sent as soon as nothing else is on its way.
  useEffect(() => {
    if (items.some((item) => item.status === 'sending')) return
    const next = items.find((item) => item.status === 'waiting')
    const source = next && sources.current.get(next.key)
    if (!next || !source) return
    const { key } = next
    const stop = new AbortController()
    stops.current.set(key, stop)
    dispatch({ type: 'sending', key })
    void (async () => {
      try {
        const file = await uploadFile(await acceptedFile(source.file), { signal: stop.signal })
        dispatch({ type: 'saved', key, file })
      } catch (error) {
        // A file the user took off while it was sending has nothing left to report.
        if (!stop.signal.aborted) dispatch({ type: 'failed', key, problem: fieldError(error, 'file') ?? errorMessage(error), retryable: canRetry(error) })
      } finally {
        stops.current.delete(key)
      }
    })()
  }, [items])

  // Closing the editor stops what is on its way and lets go of the pictures made for the previews.
  useEffect(() => {
    const running = stops.current
    const held = sources.current
    return () => {
      for (const stop of running.values()) stop.abort()
      for (const source of held.values()) if (source.preview) URL.revokeObjectURL(source.preview)
    }
  }, [])

  const add = useCallback((files: FileList | File[] | null) => {
    const added = pickedFiles(files).map((file): UploadItem => {
      const key = `new-${nextKey.current++}`
      const preview = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined
      sources.current.set(key, { file, preview })
      return { key, name: file.name, pdf: isPdf(file), preview, source: file, status: 'waiting' }
    })
    if (added.length > 0) dispatch({ type: 'add', items: added })
  }, [])

  const remove = useCallback((key: string) => {
    stops.current.get(key)?.abort()
    const source = sources.current.get(key)
    if (source?.preview) URL.revokeObjectURL(source.preview)
    sources.current.delete(key)
    dispatch({ type: 'remove', key })
  }, [])

  const retry = useCallback((key: string) => dispatch({ type: 'retry', key }), [])

  return { items, add, remove, retry }
}
