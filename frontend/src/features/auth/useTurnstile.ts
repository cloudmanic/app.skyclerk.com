//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage, GENERIC_ERROR } from '../../lib/api'
import { fetchRegistrationConfig } from './api'

/** Where Cloudflare serves the security check from. `explicit` stops it from drawing before it is told where. */
export const TURNSTILE_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

/** Shown when the server cannot say which key to use. */
export const CONFIG_PROBLEM = 'Registration is temporarily unavailable. Please try again in a moment.'

/** Shown when Cloudflare's script did not arrive, as behind some blockers and firewalls. */
export const SCRIPT_PROBLEM = 'The security check could not load. Check your connection, turn off any blocker for this page, and try again.'

/** Shown when the check itself reports a failure. */
export const WIDGET_PROBLEM = 'The security check did not finish. Please try again.'

/** The narrowest the wide form of the check can be drawn, in pixels. */
const FLEXIBLE_MIN_WIDTH = 300

/** What the app sets when it asks Cloudflare to draw a check. */
export interface TurnstileOptions {
  sitekey: string
  action: string
  size: 'flexible' | 'compact'
  theme: 'auto'
  callback: (token: string) => void
  'expired-callback': () => void
  'timeout-callback': () => void
  'error-callback': () => boolean
}

/** The part of Cloudflare's script the app uses. */
export interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileOptions) => string | null | undefined
  reset: (widgetId?: string) => void
  remove: (widgetId: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

let scriptLoading: Promise<TurnstileApi> | null = null

/**
 * Loads Cloudflare's script once and returns its API. A failed load is forgotten, so trying again really tries again.
 */
export function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  scriptLoading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = TURNSTILE_SCRIPT
    script.async = true
    /** Ends the load one way or the other and lets the next call start a new one. */
    function settle() {
      scriptLoading = null
      if (window.turnstile) {
        resolve(window.turnstile)
      } else {
        script.remove()
        reject(new Error(SCRIPT_PROBLEM))
      }
    }
    script.addEventListener('load', settle)
    script.addEventListener('error', settle)
    document.head.appendChild(script)
  })
  return scriptLoading
}

/** Where the security check stands. */
export type TurnstileStatus = 'loading' | 'ready' | 'solved' | 'failed'

/** The security check as a form sees it. */
export interface TurnstileCheck {
  status: TurnstileStatus
  /** The proof to send with the form. It works once and runs out after a few minutes. */
  token: string | null
  /** Why the check failed, when it did. */
  problem: string | null
  /** Give this to the `ref` of the empty element the check is drawn in. */
  mount: (element: HTMLDivElement | null) => void
  /** Starts the check over. Call it after the server has seen the token, because it cannot be sent twice. */
  reset: () => void
  /** Tries again after a failure. */
  retry: () => void
}

interface CheckState {
  status: TurnstileStatus
  token: string | null
  problem: string | null
}

const LOADING: CheckState = { status: 'loading', token: null, problem: null }
const READY: CheckState = { status: 'ready', token: null, problem: null }

/**
 * Draws Cloudflare's "are you human" check and keeps its token. The server refuses a sign-up without one.
 * `action` names the form, and the server checks that the token was made for it.
 */
export function useTurnstile(action: string): TurnstileCheck {
  const container = useRef<HTMLDivElement | null>(null)
  // The element arrives after the first draw, and its arrival must start the check.
  const [mounted, setMounted] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<CheckState>(LOADING)
  const widget = useRef<{ api: TurnstileApi; id: string } | null>(null)

  useEffect(() => {
    const element = container.current
    if (!mounted || !element) return
    let stopped = false

    /** Gets the key and the script, then draws the check. */
    async function start(container: HTMLDivElement) {
      let siteKey: string
      try {
        siteKey = await fetchRegistrationConfig()
      } catch (error) {
        // The server's own words are shown when it has some; "something went wrong" would not say what to do.
        const said = errorMessage(error, CONFIG_PROBLEM)
        if (!stopped) setState({ status: 'failed', token: null, problem: said === GENERIC_ERROR ? CONFIG_PROBLEM : said })
        return
      }
      let api: TurnstileApi
      try {
        api = await loadTurnstile()
      } catch {
        if (!stopped) setState({ status: 'failed', token: null, problem: SCRIPT_PROBLEM })
        return
      }
      if (stopped) return
      // The check may answer while it is still being drawn, before its id is known.
      let id: string | null | undefined = null
      /** Starts the drawn check over after its token ran out. */
      const startOver = () => {
        setState(READY)
        if (id) api.reset(id)
      }
      id = api.render(container, {
        sitekey: siteKey,
        action,
        // The wide form does not fit the narrowest phones and would push the page sideways.
        size: container.clientWidth > 0 && container.clientWidth < FLEXIBLE_MIN_WIDTH ? 'compact' : 'flexible',
        theme: 'auto',
        callback: (token) => setState({ status: 'solved', token, problem: null }),
        'expired-callback': startOver,
        'timeout-callback': startOver,
        'error-callback': () => {
          setState({ status: 'failed', token: null, problem: WIDGET_PROBLEM })
          // Tells Cloudflare the failure is shown to the person, so it does not also log it.
          return true
        },
      })
      if (!id) {
        setState({ status: 'failed', token: null, problem: WIDGET_PROBLEM })
        return
      }
      widget.current = { api, id }
      // The check can pass while it is being drawn, and that answer must not be overwritten.
      setState((was) => (was.status === 'loading' ? READY : was))
    }

    void start(element)
    return () => {
      stopped = true
      if (widget.current) {
        widget.current.api.remove(widget.current.id)
        widget.current = null
      }
    }
  }, [mounted, action, attempt])

  const mount = useCallback((element: HTMLDivElement | null) => {
    container.current = element
    setMounted(Boolean(element))
  }, [])

  const reset = useCallback(() => {
    if (!widget.current) return
    setState(READY)
    widget.current.api.reset(widget.current.id)
  }, [])

  const retry = useCallback(() => {
    if (widget.current) {
      setState(READY)
      widget.current.api.reset(widget.current.id)
    } else {
      setState(LOADING)
      setAttempt((count) => count + 1)
    }
  }, [])

  return { ...state, mount, reset, retry }
}
