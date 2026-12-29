//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useCallback, useSyncExternalStore } from 'react'

/** A window wide enough for the sidebar, where a list and its detail stand side by side. */
export const WIDE = '(min-width: 900px)'

/** A device used by touch, such as a phone, which has a camera to take a receipt with. */
export const TOUCH = '(pointer: coarse)'

/**
 * Says whether a CSS media query matches now, and again whenever that changes. Use it only where the
 * screen must draw different things, not just draw them differently, which CSS does alone.
 */
export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (notify: () => void) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', notify)
      return () => list.removeEventListener('change', notify)
    },
    [query],
  )
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  )
}
