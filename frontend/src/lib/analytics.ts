//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { config } from './config'
import { getSession } from './session'

type Mixpanel = typeof import('mixpanel-browser/dist/mixpanel-core.cjs.js').default

let loading: Promise<Mixpanel | null> | null = null

/**
 * Says whether events may be sent. A build that holds the live key can still be run on a developer's own
 * computer, and test clicks there must not land in the live numbers or change a real person's profile.
 */
export function trackingAllowed(key: string, hostname: string): boolean {
  if (!key) return false
  return !/^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\]|.*\.local|.*\.test)$/i.test(hostname)
}

/**
 * Loads Mixpanel the first time something is tracked. It stays out of the first download of the app, and it
 * never loads at all when no key is set, as on a developer's computer.
 */
function mixpanel(): Promise<Mixpanel | null> {
  if (!trackingAllowed(config.mixpanelKey, window.location.hostname)) return Promise.resolve(null)
  // The core build leaves out session recording, which the app does not use and which is most of the library's size.
  loading ??= import('mixpanel-browser/dist/mixpanel-core.cjs.js')
    .then((module) => {
      module.default.init(config.mixpanelKey)
      return module.default
    })
    .catch(() => null)
  return loading
}

/** The person Mixpanel should file events under. */
export interface TrackedUser {
  id: number
  first_name: string
  last_name: string
  email: string
}

/**
 * Tells Mixpanel who is signed in.
 */
export function identify(user: TrackedUser) {
  void mixpanel().then((mp) => {
    if (!mp) return
    mp.identify(String(user.id))
    mp.people.set({ $first_name: user.first_name, $last_name: user.last_name, $email: user.email })
  })
}

/**
 * Records that something happened. Every event says it came from the web app and which business it was for.
 */
export function track(event: string, properties: Record<string, unknown> = {}) {
  const accountId = getSession().accountId
  void mixpanel().then((mp) => mp?.track(event, { app: 'web', accountId, ...properties }))
}

/**
 * Forgets who was signed in, so the next person on this browser is not filed under them.
 */
export function resetAnalytics() {
  if (!loading) return
  void loading.then((mp) => mp?.reset())
}
