//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { logout } from '../api/core'
import { ApiError, api } from '../lib/api'
import { useSession } from '../lib/session'

/** How often the server is asked whether the business may still be used. */
export const PING_EVERY_MS = 10_000

/** What the server says about the open business: "ok", "delinquent", "expired" or "logout". */
interface PingAnswer {
  status?: string
}

/** What the app must do about a ping's answer. */
export type PingVerdict = 'stay' | 'paywall' | 'logout'

/**
 * Decides what a ping's answer means. A business whose trial ran out or whose payment failed goes to the
 * paywall. A sign-in the server no longer accepts is signed out. Anything else, such as a lost connection,
 * changes nothing, so a weak signal cannot sign anyone out.
 */
export function pingVerdict(answer: PingAnswer | null, error?: unknown): PingVerdict {
  if (error instanceof ApiError && error.status === 401) return 'logout'
  if (answer?.status === 'logout') return 'logout'
  if (answer?.status === 'delinquent' || answer?.status === 'expired') return 'paywall'
  return 'stay'
}

/**
 * Asks the server every few seconds whether the open business may still be used, and acts on the answer.
 * It draws nothing. This is the one place that signs out on a refused sign-in or sends a business to the paywall.
 */
export function Ping() {
  const { token, accountId } = useSession()
  const navigate = useNavigate()
  const client = useQueryClient()
  const { pathname } = useLocation()
  const onPaywall = pathname.startsWith('/paywall')

  useEffect(() => {
    if (!token || !accountId) return
    let stopped = false

    /** Asks once and acts on the answer. */
    async function ask() {
      // A hidden tab has no one to send anywhere; it asks again the moment it is shown.
      if (document.hidden) return
      let verdict: PingVerdict
      try {
        verdict = pingVerdict(await api.get<PingAnswer>('/ping'))
      } catch (error) {
        verdict = pingVerdict(null, error)
      }
      if (stopped) return
      if (verdict === 'logout') {
        logout(client, { expired: true })
        void navigate('/login', { replace: true })
      } else if (verdict === 'paywall' && !onPaywall) {
        void navigate('/paywall', { replace: true })
      }
    }

    void ask()
    const timer = window.setInterval(() => void ask(), PING_EVERY_MS)
    document.addEventListener('visibilitychange', ask)
    return () => {
      stopped = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', ask)
    }
  }, [token, accountId, onPaywall, navigate, client])

  return null
}
