//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRefresh } from '../../api/core'
import { uploadFile } from '../../api/files'
import { addSnapClerkByFileId, type SnapClerkDetails } from '../../api/snapclerk'
import { errorMessage } from '../../lib/api'
import { sortFiles, type Refusal } from './receiptFile'
import { noUploads, tallyUploads, uploadPhase, uploadReducer, type UploadAction, type UploadItem, type UploadPhase, type UploadTally } from './uploads'

/** How many receipts are on their way at once. More would only make each one slower on a phone's connection. */
const AT_ONCE = 3

/** What to say when the server gives no reason of its own. */
const SEND_FAILED = 'We could not send this receipt. Please try again.'

/** The chosen receipts and what can be done with them. */
export interface ReceiptUploads {
  items: UploadItem[]
  tally: UploadTally
  phase: UploadPhase
  /** Takes the files that can be sent and returns the ones that cannot, each with its reason. */
  add: (files: File[]) => Refusal[]
  /** Takes a file off the list. A file on its way stays. */
  remove: (key: number) => void
  /** Sends every file that is waiting or failed, and returns how things stand when all are answered. */
  send: (details: SnapClerkDetails) => Promise<UploadTally>
  /** Sends one failed file again. */
  retry: (key: number, details: SnapClerkDetails) => Promise<UploadTally>
  /** Gives up on everything still on its way. Call it when the sheet closes. */
  stop: () => void
}

/**
 * Holds the receipts chosen in the sheet and sends them. Each receipt is two calls: the file is stored,
 * then a receipt is made from it. A receipt whose second call failed is sent again from that call, so the
 * file is not stored twice.
 */
export function useReceiptUploads(): ReceiptUploads {
  const refresh = useRefresh()
  const [state, setState] = useState(() => noUploads())
  // Sending runs across many renders, so it reads and writes the list here, where it is never out of date.
  const latest = useRef(state)
  const flying = useRef(new Set<number>())
  const stopped = useRef(false)
  const abort = useRef<AbortController | null>(null)

  /** Applies one event to the list and draws the result. */
  const apply = useCallback((action: UploadAction) => {
    if (stopped.current) return
    latest.current = uploadReducer(latest.current, action)
    setState(latest.current)
  }, [])

  /** Sends one receipt through the calls it still needs. */
  const sendOne = useCallback(
    async (key: number, details: SnapClerkDetails) => {
      const item = latest.current.items.find((other) => other.key === key)
      if (!item || item.status === 'done' || flying.current.has(key)) return
      flying.current.add(key)
      abort.current ??= new AbortController()
      apply({ type: 'start', key })
      try {
        let fileId = item.fileId
        if (fileId === null) {
          fileId = (await uploadFile(item.file, { signal: abort.current.signal })).id
          if (stopped.current) return
          apply({ type: 'stored', key, fileId })
        }
        await addSnapClerkByFileId(fileId, details)
        // The sheet may be gone by now. The receipt exists all the same, so the list must show it.
        if (stopped.current) void refresh()
        apply({ type: 'done', key })
      } catch (error) {
        apply({ type: 'failed', key, error: errorMessage(error, SEND_FAILED) })
      } finally {
        flying.current.delete(key)
      }
    },
    [apply, refresh],
  )

  /** Sends the given receipts, a few at a time. */
  const sendKeys = useCallback(
    async (keys: number[], details: SnapClerkDetails) => {
      const queue = [...keys]
      /** Takes receipts off the queue until it is empty. */
      async function work() {
        for (let key = queue.shift(); key !== undefined; key = queue.shift()) await sendOne(key, details)
      }
      await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, work))
      return tallyUploads(latest.current.items)
    },
    [sendOne],
  )

  const add = useCallback(
    (files: File[]) => {
      const { taken, refused } = sortFiles(
        files,
        latest.current.items.map((item) => item.file),
      )
      if (taken.length > 0) apply({ type: 'add', files: taken })
      return refused
    },
    [apply],
  )

  const remove = useCallback((key: number) => apply({ type: 'remove', key }), [apply])

  const send = useCallback(
    (details: SnapClerkDetails) => {
      const waiting = latest.current.items.filter((item) => item.status === 'ready' || item.status === 'failed')
      return sendKeys(
        waiting.map((item) => item.key),
        details,
      )
    },
    [sendKeys],
  )

  const retry = useCallback((key: number, details: SnapClerkDetails) => sendKeys([key], details), [sendKeys])

  const stop = useCallback(() => {
    stopped.current = true
    abort.current?.abort()
  }, [])

  // A sheet that goes away without saying so must not leave files uploading for nobody. React may run
  // this more than once for one sheet, so coming back on screen takes the stop back.
  useEffect(() => {
    stopped.current = false
    return stop
  }, [stop])

  const tally = tallyUploads(state.items)
  return { items: state.items, tally, phase: uploadPhase(tally), add, remove, send, retry, stop }
}
