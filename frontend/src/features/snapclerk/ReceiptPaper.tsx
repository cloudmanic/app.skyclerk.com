//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { FileText, Maximize2 } from 'lucide-react'
import { useState, type MouseEvent } from 'react'
import type { SnapClerk } from '../../api/types'
import { useOverlay } from '../../design/overlays'
import { ErrorState, LoadingState } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { LINK_KEEP_MS, originals, pictures } from './pictureCache'
import { formatBytes, isPdf } from './receiptFile'

interface ReceiptPaperProps {
  receipt: SnapClerk
  /** When the receipt came from the server, which is how old its file links are. */
  loadedAt: number
  /** Loads the receipt again and returns it with new file links. */
  reload: () => Promise<SnapClerk>
}

/**
 * The receipt itself on a sheet with a thin edge: the picture, or the first page of a PDF as the server
 * drew it. A click opens the file full size in a new tab. The server's links to a file stop working after
 * five minutes, so a picture that does not load and a click on an old link both ask for a new one first.
 */
export function ReceiptPaper({ receipt, loadedAt, reload }: ReceiptPaperProps) {
  const overlay = useOverlay()
  const file = receipt.file
  const pdf = isPdf(file)
  const [failed, setFailed] = useState<string[]>([])
  const [asked, setAsked] = useState(false)
  const [asking, setAsking] = useState(false)
  const [shown, setShown] = useState<string | null>(null)

  // A PDF cannot be drawn here, so its picture is the thumbnail the server made of its first page.
  const cache = pdf ? pictures : originals
  const fresh = (pdf ? file.thumb_600_by_600_url : file.url) || ''
  const kept = fresh && file.id ? cache.urlFor(file.id, fresh) : fresh
  const src = [kept, fresh].find((link) => link && !failed.includes(link)) ?? ''

  /** Asks the server for links that work now. */
  async function askAgain() {
    setAsking(true)
    try {
      await reload()
    } catch {
      // The picture stays missing, and the message below offers another try.
    } finally {
      setAsking(false)
    }
  }

  /** Drops a link that did not load. When that was the newest one, new links are asked for once. */
  function onPictureError() {
    cache.drop(file.id)
    const gone = [...failed, src]
    setFailed(gone)
    if (gone.includes(fresh) && !asked) {
      setAsked(true)
      void askAgain()
    }
  }

  /** Starts over after the picture could not be loaded. */
  function tryAgain() {
    setFailed([])
    setAsked(true)
    void askAgain()
  }

  /** Opens the file. A link old enough to have stopped working is replaced by a new one first. */
  async function open(event: MouseEvent<HTMLAnchorElement>) {
    if (Date.now() - loadedAt < LINK_KEEP_MS) return
    event.preventDefault()
    // The tab must open during the click, or the browser blocks it as a pop-up.
    const tab = window.open('', '_blank')
    try {
      const url = (await reload()).file.url
      if (tab) tab.location.href = url
      else window.location.assign(url)
    } catch (error) {
      tab?.close()
      await overlay.message({ title: 'Could not open the receipt', message: errorMessage(error) })
    }
  }

  const picture = src ? (
    <span className="relative flex min-h-[180px] w-full items-center justify-center bg-panel">
      {shown !== src && <LoadingState text="Getting your receipt…" className="absolute inset-0 justify-center" />}
      <img
        src={src}
        alt={pdf ? 'First page of the receipt' : 'The receipt'}
        onLoad={() => setShown(src)}
        onError={onPictureError}
        className="relative max-h-[420px] w-full object-contain"
        data-testid="receipt-picture"
      />
    </span>
  ) : pdf ? (
    <span className="flex min-h-[180px] w-full flex-col items-center justify-center gap-2 bg-panel text-ink2">
      <FileText size={34} strokeWidth={1.8} aria-hidden="true" />
      <span className="t-label">PDF</span>
    </span>
  ) : null

  if (!picture) {
    if (asking) return <LoadingState text="Getting your receipt…" className="min-h-[220px] justify-center border border-rule bg-sheet" />
    return <ErrorState message="We could not load the picture of this receipt." onRetry={tryAgain} />
  }

  return (
    <a
      href={file.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(event) => void open(event)}
      className="block w-full border border-rule bg-sheet text-ink transition-opacity hover:opacity-90 active:opacity-75"
      data-testid="receipt-file"
    >
      {picture}
      <span className="flex min-h-11 items-center gap-3 border-t border-rule px-3.5">
        <span className="t-small-strong flex shrink-0 items-center gap-2">
          {pdf ? <FileText size={15} strokeWidth={2.4} aria-hidden="true" /> : <Maximize2 size={15} strokeWidth={2.4} aria-hidden="true" />}
          {pdf ? 'Open the PDF' : 'View full size'}
        </span>
        <span className="t-small min-w-0 flex-1 truncate text-right text-ink2">
          {file.name} · {formatBytes(file.size)}
        </span>
      </span>
    </a>
  )
}
