//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

/** How long a link to a file is reused. The server's links stop working after five minutes. */
export const LINK_KEEP_MS = 4 * 60_000

/** A link and when it was first seen. */
interface Kept {
  url: string
  since: number
}

/** Remembers one working link per file. */
export interface PictureCache {
  /** Returns the link to show for a file: the one already on screen while it still works, else the new one. */
  urlFor: (fileId: number, fresh: string) => string
  /** Forgets a file's link, after it failed to load. */
  drop: (fileId: number) => void
}

/**
 * Makes a memory of file links. The server signs a new link for every file each time a list is loaded, and
 * a picture drawn from a new link is downloaded again. A list that reloads in the background would redraw
 * every picture each time, so a file keeps its first link for as long as that link works.
 */
export function createPictureCache(now: () => number = Date.now): PictureCache {
  const kept = new Map<number, Kept>()
  return {
    urlFor(fileId, fresh) {
      const known = kept.get(fileId)
      if (known && now() - known.since < LINK_KEEP_MS) return known.url
      kept.set(fileId, { url: fresh, since: now() })
      return fresh
    },
    drop(fileId) {
      kept.delete(fileId)
    },
  }
}

/** The links of the small pictures in the list. */
export const pictures = createPictureCache()

/** The links of the receipts shown large. A file's small picture and its full file have different links. */
export const originals = createPictureCache()
