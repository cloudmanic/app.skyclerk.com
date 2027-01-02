//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useCallback, useEffect, useRef } from 'react'
import { useBlocker } from 'react-router'
import { useOverlay } from '../design/overlays'

/**
 * Asks before the person leaves a form with changes that are not saved: by a link, by Back, and by closing the tab.
 * It returns a function that runs a navigation without asking, for after a save.
 */
export function useLeaveGuard(hasChanges: boolean): (go: () => void) => void {
  const overlay = useOverlay()
  const isFree = useRef(false)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => hasChanges && !isFree.current && currentLocation.pathname !== nextLocation.pathname)
  const isBlocked = blocker.state === 'blocked'

  // Back can be pressed again while the question is open, and the answer is then about the newest try.
  const latest = useRef(blocker)
  useEffect(() => {
    latest.current = blocker
  }, [blocker])

  useEffect(() => {
    if (!isBlocked) return
    void overlay.confirm({ title: 'Leave without saving?', message: 'What you filled in will be lost.', cancel: 'Keep editing', confirm: 'Leave', danger: true }).then((leaves) => {
      if (leaves) latest.current.proceed?.()
      else latest.current.reset?.()
    })
  }, [isBlocked, overlay])

  // The browser asks in its own words when the tab is closed or loaded again.
  useEffect(() => {
    if (!hasChanges) return
    /** Makes the browser ask. */
    function ask(event: BeforeUnloadEvent) {
      event.preventDefault()
    }
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [hasChanges])

  return useCallback((go) => {
    isFree.current = true
    try {
      go()
    } finally {
      isFree.current = false
    }
  }, [])
}
