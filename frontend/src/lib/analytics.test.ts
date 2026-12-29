//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { afterEach, describe, expect, it, vi } from 'vitest'
import { signInForTest } from '../test/render'
import { identify, resetAnalytics, track, trackingAllowed } from './analytics'

const MIXPANEL_MODULE = 'mixpanel-browser/dist/mixpanel-core.cjs.js'

const JANE = { id: 7, first_name: 'Jane', last_name: 'Baker', email: 'jane@example.com' }

/** A stand-in for Mixpanel that records what it is told. */
function fakeMixpanel() {
  return { init: vi.fn(), identify: vi.fn(), track: vi.fn(), reset: vi.fn(), people: { set: vi.fn() } }
}

/** Lets the promises that load Mixpanel and pass an event on run to their end. */
async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

interface Build {
  /** The Mixpanel key the build holds. Empty means none, as on a developer's computer. */
  key?: string
  /** The host the app is open on. */
  hostname?: string
  /** Makes the download of Mixpanel fail, as an ad blocker does. */
  blocked?: boolean
}

/**
 * Loads the analytics module as a given build on a given host, with Mixpanel replaced by a stand-in.
 * `loads` counts how often the library was downloaded.
 */
async function loadAnalytics({ key = 'live-key', hostname = 'app.skyclerk.com', blocked = false }: Build = {}) {
  const mixpanel = fakeMixpanel()
  const loads = vi.fn()
  vi.resetModules()
  vi.stubGlobal('location', { hostname })
  vi.doMock('./config', () => ({ config: { mixpanelKey: key } }))
  vi.doMock(MIXPANEL_MODULE, () => {
    loads()
    if (blocked) throw new Error('The download was blocked.')
    return { default: mixpanel }
  })
  const analytics = await import('./analytics')
  return { analytics, mixpanel, loads }
}

afterEach(() => {
  vi.doUnmock('./config')
  vi.doUnmock(MIXPANEL_MODULE)
  vi.resetModules()
})

describe('trackingAllowed', () => {
  it('is off without a key', () => {
    expect(trackingAllowed('', 'app.skyclerk.com')).toBe(false)
  })

  it('is on for the live site', () => {
    expect(trackingAllowed('key', 'app.skyclerk.com')).toBe(true)
  })

  it.each(['localhost', 'LOCALHOST', '127.0.0.1', '127.1.2.3', '0.0.0.0', '[::1]', 'skyclerk.local', 'app.skyclerk.test'])('is off on %s even with a key', (hostname) => {
    expect(trackingAllowed('key', hostname)).toBe(false)
  })

  it.each(['localhost.example.com', 'mylocalhost', '127.example.com', 'local.skyclerk.com', 'test.skyclerk.com'])('is on for %s, which only looks like a developer\'s computer', (hostname) => {
    expect(trackingAllowed('key', hostname)).toBe(true)
  })
})

describe('without a key, as in a test or on a developer\'s computer', () => {
  it('does nothing and reaches no one', async () => {
    signInForTest()
    expect(() => {
      identify(JANE)
      track('ledger-create', { amount: 5 })
      resetAnalytics()
    }).not.toThrow()
    await settle()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('never downloads Mixpanel', async () => {
    const { analytics, mixpanel, loads } = await loadAnalytics({ key: '' })
    analytics.identify(JANE)
    analytics.track('ledger-create')
    analytics.resetAnalytics()
    await settle()
    expect(loads).not.toHaveBeenCalled()
    expect(mixpanel.init).not.toHaveBeenCalled()
    expect(mixpanel.track).not.toHaveBeenCalled()
  })
})

describe('with the live key on a developer\'s computer', () => {
  it('sends nothing, so test clicks stay out of the live numbers', async () => {
    const { analytics, mixpanel, loads } = await loadAnalytics({ hostname: 'localhost' })
    analytics.identify(JANE)
    analytics.track('ledger-create')
    await settle()
    expect(loads).not.toHaveBeenCalled()
    expect(mixpanel.identify).not.toHaveBeenCalled()
    expect(mixpanel.track).not.toHaveBeenCalled()
  })
})

describe('track', () => {
  it('records the event with the app and the open business', async () => {
    signInForTest()
    const { analytics, mixpanel } = await loadAnalytics()
    analytics.track('ledger-create', { type: 'income', amount: 12.5 })
    await settle()
    expect(mixpanel.init).toHaveBeenCalledWith('live-key')
    expect(mixpanel.track).toHaveBeenCalledWith('ledger-create', { app: 'web', accountId: 1, type: 'income', amount: 12.5 })
  })

  it('records an event that has nothing more to say', async () => {
    signInForTest(null)
    const { analytics, mixpanel } = await loadAnalytics()
    analytics.track('login')
    await settle()
    expect(mixpanel.track).toHaveBeenCalledWith('login', { app: 'web', accountId: null })
  })

  it('files the event under the business that was open when it happened', async () => {
    signInForTest()
    const { analytics, mixpanel } = await loadAnalytics()
    const session = await import('./session')
    analytics.track('account-switch')
    session.setAccountId(2)
    await settle()
    expect(mixpanel.track).toHaveBeenCalledWith('account-switch', { app: 'web', accountId: 1 })
  })

  it('lets an event say which business it is about', async () => {
    signInForTest()
    const { analytics, mixpanel } = await loadAnalytics()
    analytics.track('account-create', { accountId: 99 })
    await settle()
    expect(mixpanel.track).toHaveBeenCalledWith('account-create', { app: 'web', accountId: 99 })
  })

  it('downloads and sets up Mixpanel once, however many events follow', async () => {
    const { analytics, mixpanel, loads } = await loadAnalytics()
    analytics.track('one')
    analytics.track('two')
    await settle()
    analytics.track('three')
    await settle()
    expect(loads).toHaveBeenCalledTimes(1)
    expect(mixpanel.init).toHaveBeenCalledTimes(1)
    expect(mixpanel.track.mock.calls.map(([event]) => event)).toEqual(['one', 'two', 'three'])
  })

  it('goes on quietly when Mixpanel cannot be downloaded', async () => {
    const { analytics, mixpanel } = await loadAnalytics({ blocked: true })
    analytics.track('ledger-create')
    analytics.identify(JANE)
    analytics.resetAnalytics()
    await settle()
    expect(mixpanel.track).not.toHaveBeenCalled()
    expect(mixpanel.identify).not.toHaveBeenCalled()
    expect(mixpanel.reset).not.toHaveBeenCalled()
  })
})

describe('identify', () => {
  it('tells Mixpanel who is signed in', async () => {
    const { analytics, mixpanel } = await loadAnalytics()
    analytics.identify(JANE)
    await settle()
    expect(mixpanel.identify).toHaveBeenCalledWith('7')
    expect(mixpanel.people.set).toHaveBeenCalledWith({ $first_name: 'Jane', $last_name: 'Baker', $email: 'jane@example.com' })
  })
})

describe('resetAnalytics', () => {
  it('forgets who was signed in', async () => {
    const { analytics, mixpanel } = await loadAnalytics()
    analytics.identify(JANE)
    analytics.resetAnalytics()
    await settle()
    expect(mixpanel.reset).toHaveBeenCalledTimes(1)
  })

  it('does not download Mixpanel only to forget someone it never knew', async () => {
    const { analytics, mixpanel, loads } = await loadAnalytics()
    analytics.resetAnalytics()
    await settle()
    expect(loads).not.toHaveBeenCalled()
    expect(mixpanel.reset).not.toHaveBeenCalled()
  })
})
