//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useEffect, useEffectEvent } from 'react'

/** How to back out of everything that is open above the page, oldest first. Escape goes to the last one. */
const layers: Array<() => void> = []

/**
 * Gives Escape to the top layer only. It listens before anything on the page does, so the layer under it
 * never sees the key.
 */
function onKey(event: KeyboardEvent) {
  const back = layers[layers.length - 1]
  if (event.key !== 'Escape' || !back) return
  event.stopPropagation()
  back()
}

/**
 * Makes a component a layer above the page. While `open`, this layer gets Escape and the one under it does
 * not, so a menu inside a sheet closes without closing the sheet.
 */
export function useLayer(open: boolean, onEscape: () => void): void {
  const back = useEffectEvent(onEscape)
  useEffect(() => {
    if (!open) return
    const layer = () => back()
    if (layers.length === 0) document.addEventListener('keydown', onKey, true)
    layers.push(layer)
    return () => {
      layers.splice(layers.indexOf(layer), 1)
      if (layers.length === 0) document.removeEventListener('keydown', onKey, true)
    }
  }, [open])
}
