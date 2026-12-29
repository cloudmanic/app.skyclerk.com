//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { FileText, X } from 'lucide-react'
import { useCallback, useState } from 'react'
import { IconButton, Pill } from '../../design/buttons'
import { PenWord } from '../../design/marks'
import { PenSign } from '../../design/pen'
import { Spinner } from '../../design/states'
import { fileSummary, isPdf } from './receiptFile'
import { busyWords, isBusy, type UploadItem } from './uploads'

interface FilePreviewProps {
  file: File
}

/**
 * A small look at a chosen file before it is sent: the picture itself, or a page sign for a PDF and for
 * a picture the browser cannot draw.
 */
export function FilePreview({ file }: FilePreviewProps) {
  const [broken, setBroken] = useState(false)
  // The browser keeps a picture's address alive until it is given back, so it is made when the picture
  // comes on screen and given back when it leaves.
  const show = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img) return
      const url = URL.createObjectURL(file)
      img.src = url
      return () => URL.revokeObjectURL(url)
    },
    [file],
  )

  const frame = 'flex h-[58px] w-[46px] shrink-0 items-center justify-center overflow-hidden border border-rule2/50 bg-sheet text-ink2'
  if (!isPdf(file) && !broken) return <img ref={show} alt="" onError={() => setBroken(true)} className={`${frame} object-cover`} data-testid="upload-preview" />
  return (
    <span aria-hidden="true" className={frame} data-testid="upload-page">
      <FileText size={20} strokeWidth={2} />
    </span>
  )
}

interface UploadRowProps {
  item: UploadItem
  onRemove: () => void
  onRetry: () => void
}

/**
 * One chosen receipt in the sheet: a look at the file, its name, and how its sending is going, with a way
 * to take it off before it is sent and to try again when it failed.
 */
export function UploadRow({ item, onRemove, onRetry }: UploadRowProps) {
  const { file, status } = item
  const busy = isBusy(status)
  return (
    <div className="flex min-h-[76px] items-center gap-3 py-[9px]" data-testid={`upload-${item.key}`} data-status={status}>
      <FilePreview file={file} />
      <div className="min-w-0 flex-1">
        <p className="t-name truncate text-ink">{file.name}</p>
        {status === 'failed' ? (
          <p role="alert" className="t-meta mt-1 text-out">
            {item.error}
          </p>
        ) : (
          <p className="t-meta mt-1 text-ink2">{busy ? busyWords(status) : fileSummary(file)}</p>
        )}
      </div>
      {busy && <Spinner size={7} label={`${busyWords(status)} ${file.name}`} className="shrink-0" />}
      {status === 'done' && (
        <span className="flex shrink-0 items-center gap-1">
          <PenSign kind="tick" color="var(--money-in)" size={20} />
          <PenWord tone="green">Sent</PenWord>
        </span>
      )}
      {status === 'failed' && (
        <Pill size="small" onClick={onRetry} data-testid={`upload-retry-${item.key}`}>
          Retry
        </Pill>
      )}
      {(status === 'ready' || status === 'failed') && (
        <IconButton size="small" label={`Remove ${file.name}`} icon={<X size={16} strokeWidth={2.6} />} onClick={onRemove} data-testid={`upload-remove-${item.key}`} />
      )}
    </div>
  )
}
