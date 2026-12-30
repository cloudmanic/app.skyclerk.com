//
// Date: 2026-12-30
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { ExternalLink } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Pill, pillClass } from './buttons'
import { Modal } from './modal'

/** A file that is ready to look at. */
export interface Viewed {
  name: string
  url: string
  /** `picture` draws the file in the viewer. `link` only offers a button, for a file the browser kept from opening in a tab by itself. */
  as: 'picture' | 'link'
  /** False for a picture that must stay in the viewer and gets no button to open it in a tab. */
  opensInTab?: boolean
}

interface FileViewerProps {
  viewed: Viewed
  onClose: () => void
}

/**
 * A file above the page: a picture at full size, or a button to open a file the browser did not open by
 * itself. It closes on Escape, on a click beside it and on its Close button.
 */
export function FileViewer({ viewed, onClose }: FileViewerProps) {
  return (
    <Modal label={viewed.name} onClose={onClose} className="m-4 flex max-h-[92dvh] w-full max-w-[920px] flex-col gap-3 rounded-[22px] p-4">
      <div data-testid="file-viewer" className="flex flex-col gap-3">
        {viewed.as === 'picture' ? (
          <img src={viewed.url} alt={viewed.name} className="max-h-[calc(92dvh-9.5rem)] w-full object-contain" />
        ) : (
          <p className="t-body px-1.5 pt-1.5 text-ink">Your browser kept the file from opening by itself. Use the button to open it.</p>
        )}
        <p className="t-meta truncate px-1.5 text-ink2">{viewed.name}</p>
        <div className="flex gap-2.5">
          <Pill fills={false} className="flex-1" onClick={onClose} data-testid="file-viewer-close">
            Close
          </Pill>
          {viewed.opensInTab !== false && (
            <a href={viewed.url} target="_blank" rel="noopener noreferrer" onClick={() => viewed.as === 'link' && onClose()} className={pillClass({ fills: false }, 'flex-1')} data-testid="file-viewer-link">
              <ExternalLink size={16} strokeWidth={2.5} aria-hidden="true" />
              Open in a new tab
            </a>
          )}
        </div>
      </div>
    </Modal>
  )
}

/** A way to look at files the browser holds and the server may not have yet. */
export interface LocalFileViewer {
  /** What the viewer shows now. Draw a `FileViewer` for it. */
  viewed: Viewed | null
  /** Shows a picture in the viewer, or opens a PDF in a new tab. */
  open: (file: File, kind: 'picture' | 'pdf') => void
  close: () => void
}

/**
 * Lets a chosen file be looked at before it is sent, so a wrong file is seen in time. The addresses made
 * for the files are given back to the browser when the screen that asked for them closes.
 */
export function useLocalFileViewer(): LocalFileViewer {
  const [viewed, setViewed] = useState<Viewed | null>(null)
  const addresses = useRef(new Map<File, string>())

  useEffect(() => {
    const made = addresses.current
    return () => {
      for (const url of made.values()) URL.revokeObjectURL(url)
      made.clear()
    }
  }, [])

  const open = useCallback((file: File, kind: 'picture' | 'pdf') => {
    let url = addresses.current.get(file)
    if (!url) {
      // A PDF gets its kind set here, so the tab shows it as a PDF whatever the file says it is.
      url = URL.createObjectURL(kind === 'pdf' ? new Blob([file], { type: 'application/pdf' }) : file)
      addresses.current.set(file, url)
    }
    if (kind === 'picture') {
      // A picture such as an SVG can hold a script, and a tab would run it as part of this site. An image tag does not.
      setViewed({ name: file.name, url, as: 'picture', opensInTab: false })
      return
    }
    const tab = window.open(url, '_blank')
    if (tab) tab.opener = null
    else setViewed({ name: file.name, url, as: 'link' })
  }, [])

  const close = useCallback(() => setViewed(null), [])

  return { viewed, open, close }
}
