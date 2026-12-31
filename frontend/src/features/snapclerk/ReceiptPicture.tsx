//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState } from 'react'
import type { SnapClerk } from '../../api/types'
import { ReceiptThumb } from '../../design/rows'
import { pictures } from './pictureCache'
import { receiptState } from './status'

/** After this many links of one file fail, the file has no picture and asking again is pointless. */
const MAX_TRIES = 2

interface ReceiptPictureProps {
  receipt: Pick<SnapClerk, 'status' | 'file'>
}

/**
 * The small picture in front of a receipt row. It shows the server's thumbnail, and a stand-in that fits
 * the receipt's state when there is none or it does not load, as for a PDF whose thumbnail was never made.
 */
export function ReceiptPicture({ receipt }: ReceiptPictureProps) {
  const [failed, setFailed] = useState<string[]>([])
  const state = receiptState(receipt.status)
  const fileId = receipt.file?.id ?? 0
  const fresh = receipt.file?.thumb_600_by_600_url ?? ''
  // The link already on screen is kept while it works, so a list that reloads does not download every picture again.
  const kept = fresh && fileId ? pictures.urlFor(fileId, fresh) : fresh
  const url = failed.length >= MAX_TRIES ? '' : [kept, fresh].find((link) => link && !failed.includes(link)) ?? ''

  /** Gives up on a link that did not load, so the newest one is tried next. */
  function onError() {
    pictures.drop(fileId)
    setFailed((links) => [...links, url])
  }

  return <ReceiptThumb mode={state === 'pending' ? 'reading' : state === 'rejected' ? 'unreadable' : 'plain'} url={url || null} onError={onError} />
}
