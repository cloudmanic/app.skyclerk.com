//
// Date: 2026-12-30
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState } from 'react'
import { freshLedgerFile } from '../../api/files'
import type { StoredFile } from '../../api/types'
import { useOverlay } from '../../design/overlays'
import type { Viewed } from '../../design/viewer'
import { errorMessage } from '../../lib/api'
import { isPicture } from './uploads'

/** A way to look at the files the server holds for an entry. */
export interface StoredFileViewer {
  /** The id of the file whose link is being fetched, or null. */
  busyId: number | null
  /** What the viewer shows now. Draw a `FileViewer` for it. */
  viewed: Viewed | null
  /** Shows a picture in the viewer, or opens any other file in a new tab. */
  open: (file: StoredFile) => Promise<void>
  close: () => void
}

/**
 * Opens the files of an entry. A file's link only works for five minutes, so a new one is fetched at
 * every click, never the one that came with the entry. Without an entry nothing can be fetched, and
 * `open` does nothing.
 */
export function useStoredFileViewer(ledgerId: number | undefined): StoredFileViewer {
  const overlay = useOverlay()
  const [busyId, setBusyId] = useState<number | null>(null)
  const [viewed, setViewed] = useState<Viewed | null>(null)

  /** Gets a fresh link and shows the file. */
  async function open(file: StoredFile) {
    if (busyId !== null || ledgerId === undefined) return
    const picture = isPicture(file)
    // A browser only lets a tab open during the click itself, so the tab is opened now and pointed at the file once its link is here.
    const tab = picture ? null : window.open('about:blank', '_blank')
    if (tab) tab.opener = null
    setBusyId(file.id)
    try {
      const fresh = await freshLedgerFile(ledgerId, file.id)
      if (picture) setViewed({ name: fresh.name, url: fresh.url, as: 'picture' })
      else if (tab) tab.location.replace(fresh.url)
      else setViewed({ name: fresh.name, url: fresh.url, as: 'link' })
    } catch (error) {
      tab?.close()
      void overlay.message({ title: 'The file did not open', message: errorMessage(error) })
    } finally {
      setBusyId(null)
    }
  }

  return { busyId, viewed, open, close: () => setViewed(null) }
}
