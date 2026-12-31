//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useEffect, useRef, useState } from 'react'

/**
 * Says whether a drag carries files, and not text or a link from the page itself.
 */
export function carriesFiles(event: Pick<DragEvent, 'dataTransfer'>): boolean {
  return [...(event.dataTransfer?.types ?? [])].includes('Files')
}

/**
 * Takes files dropped anywhere on the window and says whether files are being dragged over it now.
 * It listens on the whole window because a file dropped beside its target makes the browser leave the
 * app to show that file. While `takes` is false a drop is still stopped, but its files are ignored.
 */
export function useFileDrop(onFiles: (files: File[]) => void, takes: boolean = true): boolean {
  const [dragging, setDragging] = useState(false)
  // The listeners are set up once, so they read the newest handler and switch from here.
  const latest = useRef({ onFiles, takes })
  useEffect(() => {
    latest.current = { onFiles, takes }
  })

  useEffect(() => {
    // Moving over a child fires a leave for the parent, so only the count of enters and leaves says "gone".
    let depth = 0

    /** Shows the drop target while files are over the window. */
    function onEnter(event: DragEvent) {
      if (!carriesFiles(event)) return
      event.preventDefault()
      depth += 1
      if (latest.current.takes) setDragging(true)
    }

    /** Tells the browser a drop is welcome, which it only allows when this is answered. */
    function onOver(event: DragEvent) {
      if (carriesFiles(event)) event.preventDefault()
    }

    /** Hides the drop target once the files have left the window. */
    function onLeave(event: DragEvent) {
      if (!carriesFiles(event)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragging(false)
    }

    /** Hands the dropped files over. */
    function onDrop(event: DragEvent) {
      if (!carriesFiles(event)) return
      event.preventDefault()
      depth = 0
      setDragging(false)
      const files = [...(event.dataTransfer?.files ?? [])]
      if (latest.current.takes && files.length > 0) latest.current.onFiles(files)
    }

    window.addEventListener('dragenter', onEnter)
    window.addEventListener('dragover', onOver)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragenter', onEnter)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [])

  return dragging && takes
}
