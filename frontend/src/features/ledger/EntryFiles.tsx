//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { FileText } from 'lucide-react'
import { useState } from 'react'
import type { StoredFile } from '../../api/types'
import { SectionLabel } from '../../design/groups'
import { Tag } from '../../design/marks'
import { Spinner } from '../../design/states'
import { FileViewer } from '../../design/viewer'
import { isPdf } from './uploads'
import { useStoredFileViewer } from './useStoredFileViewer'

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

interface EntryFilesProps {
  ledgerId: number
  files: StoredFile[]
}

/**
 * The receipts and files of an entry. A picture opens in a viewer above the page; a PDF or any other
 * file opens in a new tab.
 */
export function EntryFiles({ ledgerId, files }: EntryFilesProps) {
  const viewer = useStoredFileViewer(ledgerId)

  if (files.length === 0) return null
  return (
    <section data-testid="entry-files">
      <SectionLabel>{files.length === 1 ? '1 file' : `${files.length} files`}</SectionLabel>
      <div className="mt-2.5 grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-x-3 gap-y-3.5 border-t-[1.5px] border-rule2 pt-3.5">
        {files.map((file) => (
          <FileThumb key={file.id} file={file} busy={viewer.busyId === file.id} onOpen={() => void viewer.open(file)} />
        ))}
      </div>
      {viewer.viewed && <FileViewer viewed={viewer.viewed} onClose={viewer.close} />}
    </section>
  )
}
