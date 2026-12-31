//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'
import { signOut } from '../lib/session'

// jsdom has no layout engine, so the few browser features the app asks about are given plain answers.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList
}
window.scrollTo = () => {}
Element.prototype.scrollIntoView = () => {}
if (!URL.createObjectURL) URL.createObjectURL = () => 'blob:test'
if (!URL.revokeObjectURL) URL.revokeObjectURL = () => {}

beforeEach(() => {
  // A test that forgets to describe the server must fail loudly, not reach the network.
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => Promise.reject(new Error(`Unexpected request in a test: ${String(input)}`))),
  )
})

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  window.sessionStorage.clear()
  signOut({ expired: true })
  vi.unstubAllGlobals()
  vi.useRealTimers()
  document.title = ''
})
