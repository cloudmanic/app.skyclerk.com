//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { afterEach, describe, expect, it, vi } from 'vitest'
import { config, PLANS, SNAPCLERK_MONTHLY_LIMIT } from './config'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('config', () => {
  it('holds a string for every value, set or not', () => {
    for (const key of ['apiBase', 'clientId', 'mixpanelKey', 'stripeKey', 'titlePrefix', 'supportEmail'] as const) {
      expect(typeof config[key]).toBe('string')
    }
  })

  it('names the app in the browser tab and says where to write for help', () => {
    expect(config.titlePrefix).toBe('Skyclerk | ')
    expect(config.supportEmail).toBe('help@skyclerk.com')
  })

  it('drops the slashes at the end of the API address, because every path starts with one', async () => {
    vi.stubEnv('VITE_API_BASE', 'https://api.example.test///')
    vi.resetModules()
    const fresh = await import('./config')
    expect(fresh.config.apiBase).toBe('https://api.example.test')
  })

  it('reads the keys from the build', async () => {
    vi.stubEnv('VITE_CLIENT_ID', 'client-1')
    vi.stubEnv('VITE_MIXPANEL_KEY', 'mix-1')
    vi.stubEnv('VITE_STRIPE_PUB_KEY', 'pk_test_1')
    vi.resetModules()
    const fresh = await import('./config')
    expect(fresh.config).toMatchObject({ clientId: 'client-1', mixpanelKey: 'mix-1', stripeKey: 'pk_test_1' })
  })
})

describe('config for a sandbox build', () => {
  it('lets a link fill in the sign-in form only when the build says so', async () => {
    vi.stubEnv('VITE_PREVIEW_LOGIN', 'true')
    vi.resetModules()
    expect((await import('./config')).config.previewLogin).toBe(true)

    vi.stubEnv('VITE_PREVIEW_LOGIN', undefined)
    vi.resetModules()
    expect((await import('./config')).config.previewLogin).toBe(false)
  })
})

describe('config without a settings file', () => {
  it('has the values a production build needs, and calls the server the app was loaded from', async () => {
    for (const key of ['VITE_API_BASE', 'VITE_CLIENT_ID', 'VITE_MIXPANEL_KEY', 'VITE_STRIPE_PUB_KEY']) vi.stubEnv(key, undefined)
    vi.resetModules()
    const fresh = await import('./config')
    expect(fresh.config.apiBase).toBe('')
    expect(fresh.config.clientId).not.toBe('')
    expect(fresh.config.mixpanelKey).not.toBe('')
    expect(fresh.config.stripeKey).toMatch(/^pk_/)
  })
})

describe('plans', () => {
  it('lists the two plans with what they cost', () => {
    expect(PLANS.Monthly).toEqual({ name: 'Monthly', price: 6, per: 'month' })
    expect(PLANS.Yearly).toEqual({ name: 'Yearly', price: 60, per: 'year' })
  })

  it('knows how many receipts a month a plan includes', () => {
    expect(SNAPCLERK_MONTHLY_LIMIT).toBe(100)
  })
})
