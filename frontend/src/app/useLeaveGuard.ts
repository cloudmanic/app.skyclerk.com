//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useCallback, useEffect, useRef } from 'react'
import { useBlocker } from 'react-router'
import { useOverlay, type ConfirmOptions } from '../design/overlays'

const QUESTION: ConfirmOptions = { title: 'Leave without saving?', message: 'What you filled in will be lost.', cancel: 'Keep editing', confirm: 'Leave', danger: true }

/** Asks the question for the form that is open, or null while no form has changes. */
let askForm: (() => Promise<boolean>) | null = null

/**
 * Says whether the open form may go away. It is for a way out that is not a link, such as opening another business.
 */
export async function mayLeaveForm(): Promise<boolean> {
  return askForm ? askForm() : true
}

/**
 * Asks before the person leaves a form with changes that are not saved: by a link, by Back, and by closing the tab.
 * It returns a function that runs a navigation without asking, for after a save. Once the form is gone it does nothing,
 * so a slow save does not pull somebody back.
 */
export function useLeaveGuard(hasChanges: boolean): (go: () => void) => void {
  const overlay = useOverlay()
  const isHere = useRef(false)
  const isFree = useRef(false)
  const waiting = useRef<(() => void) | null>(null)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => hasChanges && !isFree.current && currentLocation.pathname !== nextLocation.pathname)
  const isBlocked = blocker.state === 'blocked'

  // Back can be pressed again while the question is open, and the answer is then about the newest try.
  const latest = useRef(blocker)
  useEffect(() => {
    latest.current = blocker
  }, [blocker])

  useEffect(() => {
    isHere.current = true
    return () => {
      isHere.current = false
    }
  }, [])

  /** Runs a navigation that the blocker lets through. */
  const runFree = useCallback((go: () => void) => {
    isFree.current = true
    try {
      go()
    } finally {
      isFree.current = false
    }
  }, [])

  useEffect(() => {
    if (!isBlocked) return
    void overlay.confirm(QUESTION).then((leaves) => {
      const next = waiting.current
      waiting.current = null
      if (leaves) {
        latest.current.proceed?.()
        return
      }
      latest.current.reset?.()
      if (next) runFree(next)
    })
  }, [isBlocked, overlay, runFree])

  // The browser asks in its own words when the tab is closed or loaded again.
  useEffect(() => {
    if (!hasChanges) return
    /** Asks in the words of the app. */
    const ask = () => overlay.confirm(QUESTION)
    /** Makes the browser ask. */
    function askOnClose(event: BeforeUnloadEvent) {
      event.preventDefault()
    }
    askForm = ask
    window.addEventListener('beforeunload', askOnClose)
    return () => {
      if (askForm === ask) askForm = null
      window.removeEventListener('beforeunload', askOnClose)
    }
  }, [hasChanges, overlay])

  return useCallback(
    (go) => {
      if (!isHere.current) return
      // The question is about the page that is open now, so the page must not change under it.
      if (latest.current.state === 'blocked') waiting.current = go
      else runFree(go)
    },
    [runFree],
  )
}
