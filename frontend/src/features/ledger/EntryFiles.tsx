//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { ExternalLink, FileText } from 'lucide-react'
import { useState } from 'react'
import { freshLedgerFile } from '../../api/files'
import type { StoredFile } from '../../api/types'
import { Pill, pillClass } from '../../design/buttons'
import { SectionLabel } from '../../design/groups'
import { Tag } from '../../design/marks'
import { Modal } from '../../design/modal'
import { useOverlay } from '../../design/overlays'
import { Spinner } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { isPdf } from './uploads'

/**
 * Says whether a file is a picture the browser can show by itself.
 */
export function isPicture(file: Pick<StoredFile, 'name' | 'type'>): boolean {
  return file.type.startsWith('image/') || /\.(jpe?g|png|gif)$/i.test(file.name)
}

interface FileThumbProps {
  file: StoredFile
  busy: boolean
  onOpen: () => void
}

/**
 * One file as a small picture with its name under it. A file without a picture, or whose picture did
 * not load, shows a sheet of paper.
 */
function FileThumb({ file, busy, onOpen }: FileThumbProps) {
  const [failed, setFailed] = useState(false)
  const pdf = isPdf(file)
  return (
    <button type="button" onClick={onOpen} disabled={busy} aria-label={`Open ${file.name}`} className="group flex min-w-0 flex-col gap-1.5 text-left" data-testid={`file-${file.id}`}>
      <span className="relative flex aspect-square w-full items-center justify-center overflow-hidden border border-rule2/50 bg-sheet text-ink2 group-hover:opacity-80">
        {file.thumb_600_by_600_url && !failed ? (
          <img src={file.thumb_600_by_600_url} alt="" loading="lazy" onError={() => setFailed(true)} className="size-full object-cover" />
        ) : (
          <FileText size={26} strokeWidth={1.8} aria-hidden="true" />
        )}
        {pdf && <Tag className="absolute top-1.5 left-1.5">PDF</Tag>}
        {busy && (
          <span className="absolute inset-0 flex items-center justify-center bg-paper/75">
            <Spinner size={8} label={`Opening ${file.name}`} />
          </span>
        )}
      </span>
      <span className="t-meta truncate text-ink2">{file.name}</span>
    </button>
  )
}

/** A file whose fresh link is ready to show: a picture in the viewer, or a link for a tab that could not be opened. */
type Shown = { file: StoredFile; as: 'picture' | 'link' }

interface EntryFilesProps {
  ledgerId: number
  files: StoredFile[]
}

/**
 * The receipts and files of an entry. A picture opens in a viewer above the page; a PDF or any other
 * file opens in a new tab. A file's link only works for five minutes, so a new one is fetched at every
 * click, never the one that came with the entry.
 */
export function EntryFiles({ ledgerId, files }: EntryFilesProps) {
  const overlay = useOverlay()
  const [busyId, setBusyId] = useState<number | null>(null)
  const [shown, setShown] = useState<Shown | null>(null)

  /** Gets a fresh link and shows the file. */
  async function open(file: StoredFile) {
    if (busyId !== null) return
    const picture = isPicture(file)
    // A browser only lets a tab open during the click itself, so the tab is opened now and pointed at the file once its link is here.
    const tab = picture ? null : window.open('about:blank', '_blank')
    if (tab) tab.opener = null
    setBusyId(file.id)
    try {
      const fresh = await freshLedgerFile(ledgerId, file.id)
      if (picture) setShown({ file: fresh, as: 'picture' })
      else if (tab) tab.location.replace(fresh.url)
      else setShown({ file: fresh, as: 'link' })
    } catch (error) {
      tab?.close()
      void overlay.message({ title: 'The file did not open', message: errorMessage(error) })
    } finally {
      setBusyId(null)
    }
  }

  if (files.length === 0) return null
  return (
    <section data-testid="entry-files">
      <SectionLabel>{files.length === 1 ? '1 file' : `${files.length} files`}</SectionLabel>
      <div className="mt-2.5 grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-x-3 gap-y-3.5 border-t-[1.5px] border-rule2 pt-3.5">
        {files.map((file) => (
          <FileThumb key={file.id} file={file} busy={busyId === file.id} onOpen={() => void open(file)} />
        ))}
      </div>
      {shown && (
        <Modal label={shown.file.name} onClose={() => setShown(null)} className="m-4 flex max-h-[92dvh] w-full max-w-[920px] flex-col gap-3 rounded-[22px] p-4">
          <div data-testid="file-viewer" className="flex flex-col gap-3">
            {shown.as === 'picture' ? (
              <img src={shown.file.url} alt={shown.file.name} className="max-h-[calc(92dvh-9.5rem)] w-full object-contain" />
            ) : (
              <p className="t-body px-1.5 pt-1.5 text-ink">Your browser kept the file from opening by itself. Use the button to open it.</p>
            )}
            <p className="t-meta truncate px-1.5 text-ink2">{shown.file.name}</p>
            <div className="flex gap-2.5">
              <Pill fills={false} className="flex-1" onClick={() => setShown(null)} data-testid="file-viewer-close">
                Close
              </Pill>
              <a href={shown.file.url} target="_blank" rel="noopener noreferrer" onClick={() => shown.as === 'link' && setShown(null)} className={pillClass({ fills: false }, 'flex-1')} data-testid="file-viewer-link">
                <ExternalLink size={16} strokeWidth={2.5} aria-hidden="true" />
                Open in a new tab
              </a>
            </div>
          </div>
        </Modal>
      )}
    </section>
  )
}
