//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useRefresh } from '../../api/core'
import type { SnapClerkDetails } from '../../api/snapclerk'
import { Pill } from '../../design/buttons'
import { RowGroup } from '../../design/groups'
import { useOverlay } from '../../design/overlays'
import { Screen, Sheet } from '../../design/screen'
import { DrawnReceipt } from './DrawnReceipt'
import { FileSources } from './FileSources'
import { NO_DETAILS, ReceiptDetailsFields, type ReceiptDetails } from './ReceiptDetailsFields'
import { FILE_RULE, type Refusal } from './receiptFile'
import { UploadRow } from './UploadRow'
import { sendLabel, sentWords, type UploadTally } from './uploads'
import { useFileDrop } from './useFileDrop'
import { TOUCH, useMedia } from '../../lib/useMedia'
import { useReceiptUploads } from './useReceiptUploads'

/**
 * Turns what was typed into what the server takes, leaving out everything left empty so the reader of
 * the receipt fills it in.
 */
export function detailsToSend(details: ReceiptDetails): SnapClerkDetails {
  const sent: SnapClerkDetails = {}
  if (details.contact.trim()) sent.contact = details.contact.trim()
  if (details.category) sent.category = details.category
  if (details.labels.length > 0) sent.labels = details.labels
  if (details.note.trim()) sent.note = details.note.trim()
  return sent
}

interface RefusedFilesProps {
  refused: Refusal[]
}

/**
 * The files that were not taken, each with its reason, so nobody wonders where a file went.
 */
function RefusedFiles({ refused }: RefusedFilesProps) {
  if (refused.length === 0) return null
  return (
    <div role="alert" className="flex flex-col gap-1 text-out" data-testid="snap-refused">
      <p className="t-body-strong">{refused.length === 1 ? 'We left one file out.' : `We left ${refused.length} files out.`}</p>
      <ul className="t-small flex flex-col gap-1">
        {refused.map((file, index) => (
          <li key={`${file.name}-${index}`} className="break-words">
            <strong>{file.name}</strong>: {file.reason}
          </li>
        ))}
      </ul>
    </div>
  )
}

interface SnapReceiptSheetProps {
  onClose: () => void
}

/**
 * The sheet for sending receipts in: pick or drop one or several, say what you know about them, and watch
 * each one go. A receipt that fails says why and can be sent again.
 */
export function SnapReceiptSheet({ onClose }: SnapReceiptSheetProps) {
  const overlay = useOverlay()
  const refresh = useRefresh()
  const navigate = useNavigate()
  const touch = useMedia(TOUCH)
  const uploads = useReceiptUploads()
  const [details, setDetails] = useState<ReceiptDetails>(NO_DETAILS)
  const [refused, setRefused] = useState<Refusal[]>([])
  const { items, tally, phase } = uploads
  const sending = phase === 'sending'
  // Once a receipt has gone, the details went with it, so they are no longer offered for change.
  const started = phase === 'sending' || phase === 'settled'
  const waiting = tally.ready + tally.failed

  /** Takes picked or dropped files and says which were left out. */
  function take(files: File[]) {
    setRefused(uploads.add(files))
  }

  const dragging = useFileDrop(take, !sending)

  /** Leaves the sheet for the list, which now has the new receipts. */
  function finish(sent: number) {
    void refresh()
    if (sent > 0) overlay.toast(sentWords(sent))
    onClose()
    if (sent > 0) void navigate('/snapclerk')
  }

  /** Closes the sheet by itself once every receipt went through. Anything failed keeps it open to be seen. */
  function settle(after: UploadTally) {
    if (after.total > 0 && after.done === after.total) finish(after.done)
    else if (after.done > 0) void refresh()
  }

  /** Sends everything that is waiting. */
  async function send() {
    if (sending || waiting === 0) return
    setRefused([])
    settle(await uploads.send(detailsToSend(details)))
  }

  /** Sends one failed receipt again. */
  async function retry(key: number) {
    settle(await uploads.retry(key, detailsToSend(details)))
  }

  /** Closes the sheet, asking first when that would stop receipts on their way or drop ones not sent. */
  async function close() {
    if (sending) {
      const stop = await overlay.confirm({
        title: 'Stop sending?',
        message: 'Receipts still on their way will not be sent in.',
        confirm: 'Stop and close',
        cancel: 'Keep sending',
        danger: true,
      })
      if (!stop) return
    } else if (waiting > 0) {
      const leave = await overlay.confirm({
        title: waiting === 1 ? 'Leave without sending it?' : `Leave without sending ${waiting} receipts?`,
        confirm: 'Leave',
        cancel: 'Stay',
        danger: true,
      })
      if (!leave) return
    }
    uploads.stop()
    finish(tally.done)
  }

  const isEmpty = phase === 'empty'
  const bottom = isEmpty ? undefined : (
    <Pill variant="main" size="big" fills busy={sending} disabled={waiting === 0} onClick={() => void send()} data-testid="snap-send">
      {sending ? 'Sending…' : tally.failed > 0 && tally.ready === 0 ? (tally.failed === 1 ? 'Try again' : `Try ${tally.failed} again`) : sendLabel(waiting)}
    </Pill>
  )

  return (
    <Sheet label="Snap a receipt" onClose={() => void close()}>
      <Screen
        title="Snap a receipt"
        headline={isEmpty ? 'Snap a receipt' : 'Got it.'}
        tone="sun"
        width="form"
        hero={<p className="t-body mt-2 text-on-sun">{isEmpty ? 'Lay it flat, fill the frame, and we do the rest.' : 'All optional. It helps us file the receipt your way.'}</p>}
        bottom={bottom}
      >
        {isEmpty ? (
          <div className={`flex flex-col items-center gap-[18px] text-center ${touch ? '' : 'border border-dashed border-rule2 px-5 py-8'}`} data-testid="snap-drop-zone">
            <DrawnReceipt />
            {!touch && <p className="t-body text-ink2">Drop receipts anywhere on this sheet, or pick them from your computer.</p>}
            <FileSources onFiles={take} camera={touch} />
            <p className="t-small text-ink2">{FILE_RULE}</p>
          </div>
        ) : (
          <>
            <RowGroup title={tally.total === 1 ? 'Your receipt' : `Your ${tally.total} receipts`}>
              {items.map((item) => (
                <UploadRow key={item.key} item={item} onRemove={() => uploads.remove(item.key)} onRetry={() => void retry(item.key)} />
              ))}
            </RowGroup>
            <div className="flex flex-col gap-2">
              <FileSources onFiles={take} camera={touch} more disabled={sending} />
              <p className="t-small text-ink2">{FILE_RULE}</p>
            </div>
          </>
        )}
        <RefusedFiles refused={refused} />
        {!isEmpty && !started && <ReceiptDetailsFields value={details} onChange={setDetails} />}
        {tally.failed > 0 && !sending && (
          <p className="t-small text-ink2" data-testid="snap-failed-note">
            {tally.done > 0 ? `${tally.done} of ${tally.total} went through. ` : ''}Nothing is lost. Try again, or take a receipt off the list.
          </p>
        )}
      </Screen>
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center border-2 border-dashed border-ink bg-sun/90" data-testid="snap-drop-veil">
          <p className="t-headline text-on-sun">Drop to add</p>
        </div>
      )}
    </Sheet>
  )
}
