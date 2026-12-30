//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { Camera, FileText, Paperclip, X } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { Pill, TextButton } from '../../design/buttons'
import { SectionLabel } from '../../design/groups'
import { PenWord, Tag } from '../../design/marks'
import { Spinner } from '../../design/states'
import { FileViewer, useLocalFileViewer } from '../../design/viewer'
import { cx } from '../../lib/cx'
import type { UploadItem } from './uploads'
import { useStoredFileViewer } from './useStoredFileViewer'
import type { Uploads } from './useUploads'

/** What a file input may offer. Pictures of any kind are taken, because the ones the server refuses are turned into JPEGs first. */
const ACCEPT = 'image/*,application/pdf'

interface FileTileProps {
  item: UploadItem
  /** True when the server can be asked for a file the entry already has. */
  opensStored: boolean
  /** True while the link of this file is being fetched. */
  opening: boolean
  onOpen: () => void
  onRemove: () => void
  onRetry: () => void
}

/**
 * One file of the entry: its picture, its name, how its sending is going, and a way to take it off.
 * A click on the picture opens the file, so a wrong one is seen before the entry is saved.
 */
function FileTile({ item, opensStored, opening, onOpen, onRemove, onRetry }: FileTileProps) {
  const [broken, setBroken] = useState(false)
  const picture = item.preview ?? item.file?.thumb_600_by_600_url
  const isBusy = item.status === 'waiting' || item.status === 'sending'
  // A chosen file opens from the browser: a PDF always, a picture when the browser could draw it.
  // A file the entry already has opens from the server.
  const opens = item.source ? item.pdf || (Boolean(item.preview) && !broken) : Boolean(item.file) && opensStored
  return (
    <li className="flex min-w-0 flex-col gap-1.5" data-testid="upload" data-status={item.status}>
      <div className={cx('relative flex aspect-square w-full items-center justify-center overflow-hidden border bg-sheet text-ink2', item.status === 'failed' ? 'border-out' : 'border-rule2/50')}>
        {picture && !broken ? <img src={picture} alt="" onError={() => setBroken(true)} className="size-full object-cover" /> : <FileText size={26} strokeWidth={1.8} aria-hidden="true" />}
        {item.pdf && <Tag className="absolute bottom-1.5 left-1.5">PDF</Tag>}
        {isBusy && (
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-paper/80" role="status">
            {item.status === 'sending' && <Spinner size={7} label={`Uploading ${item.name}`} />}
            <span className="t-label-sm text-ink">{item.status === 'sending' ? 'Uploading' : 'Waiting'}</span>
          </span>
        )}
        {item.status === 'failed' && (
          <span className="absolute inset-0 flex items-center justify-center bg-paper/80">
            <PenWord tone="red">Not added</PenWord>
          </span>
        )}
        {opening && (
          <span className="absolute inset-0 flex items-center justify-center bg-paper/75">
            <Spinner size={8} label={`Opening ${item.name}`} />
          </span>
        )}
        {opens && <button type="button" onClick={onOpen} disabled={opening} aria-label={`Open ${item.name}`} className="absolute inset-0 cursor-pointer transition-colors hover:bg-ink/10" data-testid="upload-open" />}
        <button type="button" onClick={onRemove} aria-label={`Remove ${item.name}`} className="absolute top-0 right-0 flex size-11 items-start justify-end p-1.5">
          <span className="flex size-6 items-center justify-center rounded-full bg-ink text-paper">
            <X size={14} strokeWidth={3} aria-hidden="true" />
          </span>
        </button>
      </div>
      <p className="t-meta truncate text-ink2">{item.name}</p>
      {item.status === 'failed' && (
        <div>
          <p role="alert" className="t-meta text-out">
            {item.problem}
          </p>
          {item.retryable && <TextButton onClick={onRetry}>Try again</TextButton>}
        </div>
      )}
    </li>
  )
}

interface FilesFieldProps {
  uploads: Uploads
  /** The entry being changed. Its id is how the server is asked for a file the entry already has. */
  ledgerId?: number
}

/**
 * The receipts and files of the entry in the editor. Files are added by a button, by the camera on a
 * phone, or by dropping them on the section, and each one is sent as soon as it is chosen, so saving the
 * entry does not have to wait for them.
 */
export function FilesField({ uploads, ledgerId }: FilesFieldProps) {
  const fileInput = useRef<HTMLInputElement>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const [isOver, setIsOver] = useState(false)
  const chosen = useLocalFileViewer()
  const stored = useStoredFileViewer(ledgerId)
  const viewed = chosen.viewed ?? stored.viewed

  /** Opens a file: one chosen here from the browser, one the entry already has from the server. */
  function open(item: UploadItem) {
    if (item.source) chosen.open(item.source, item.pdf ? 'pdf' : 'picture')
    else if (item.file) void stored.open(item.file)
  }

  /** Closes the viewer, whichever kind of file it shows. */
  function closeViewer() {
    chosen.close()
    stored.close()
  }

  /** Says whether what is being dragged over the section is files, not text or a link. */
  function carriesFiles(event: DragEvent): boolean {
    return [...event.dataTransfer.types].includes('Files')
  }

  /** Takes the dropped files. */
  function drop(event: DragEvent) {
    if (!carriesFiles(event)) return
    event.preventDefault()
    setIsOver(false)
    uploads.add(event.dataTransfer.files)
  }

  return (
    <section
      aria-label="Receipts and files"
      onDragOver={(event) => {
        if (!carriesFiles(event)) return
        event.preventDefault()
        setIsOver(true)
      }}
      onDragLeave={() => setIsOver(false)}
      onDrop={drop}
      className={cx('-m-2 border-[1.5px] border-dashed p-2', isOver ? 'border-pen' : 'border-transparent')}
      data-testid="files-field"
    >
      <SectionLabel trailing={<span className="t-label pb-0.5 text-ink2">Pictures and PDFs</span>}>Receipts &amp; files</SectionLabel>
      {uploads.items.length > 0 && (
        <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-x-3 gap-y-3.5">
          {uploads.items.map((item) => (
            <FileTile
              key={item.key}
              item={item}
              opensStored={ledgerId !== undefined}
              opening={!item.source && item.file !== undefined && stored.busyId === item.file.id}
              onOpen={() => open(item)}
              onRemove={() => uploads.remove(item.key)}
              onRetry={() => uploads.retry(item.key)}
            />
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2.5">
        <Pill size="small" icon={<Camera size={15} strokeWidth={2.5} aria-hidden="true" />} className="not-pointer-coarse:hidden" onClick={() => cameraInput.current?.click()} data-testid="files-camera">
          Camera
        </Pill>
        <Pill size="small" icon={<Paperclip size={15} strokeWidth={2.5} aria-hidden="true" />} onClick={() => fileInput.current?.click()} data-testid="files-choose">
          Choose files
        </Pill>
        <span className="t-meta text-ink2 pointer-coarse:hidden">{isOver ? 'Drop them here.' : 'or drop them here'}</span>
      </div>
      {/* The inputs are cleared after each pick, so the same file can be chosen again after it was taken off. */}
      <input
        ref={fileInput}
        type="file"
        accept={ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-label="Add receipts and files"
        onChange={(event) => {
          uploads.add(event.target.files)
          event.target.value = ''
        }}
        data-testid="files-input"
      />
      <input
        ref={cameraInput}
        type="file"
        accept={ACCEPT}
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-label="Take a picture of a receipt"
        onChange={(event) => {
          uploads.add(event.target.files)
          event.target.value = ''
        }}
        data-testid="files-camera-input"
      />
      {viewed && <FileViewer viewed={viewed} onClose={closeViewer} />}
    </section>
  )
}
