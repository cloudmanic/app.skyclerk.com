//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { safeRedirect } from './redirect'

describe('safeRedirect', () => {
  it.each(['/ledger', '/ledger/12?tab=files', '/settings/contacts/new', '/reports/income-statement?start=2026-01-01&end=2026-12-31', '/loginx', '/registered'])('keeps the path %s', (target) => {
    expect(safeRedirect(target)).toBe(target)
  })

  it('goes home when no target is given', () => {
    expect(safeRedirect(null)).toBe('/')
    expect(safeRedirect(undefined)).toBe('/')
    expect(safeRedirect('')).toBe('/')
  })

  it.each(['https://evil.example', 'http://evil.example/ledger', '//evil.example', '//evil.example/ledger', '/\\evil.example', '\\\\evil.example', 'javascript:alert(1)', 'ledger', 'evil.example/ledger'])(
    'refuses %s, which is not a path of this app',
    (target) => {
      expect(safeRedirect(target)).toBe('/')
    },
  )

  it.each(['/\t/evil.example', '/\n/evil.example', '/\r/evil.example', '/ledger\u0000'])('refuses a path with a control character in it (%j)', (target) => {
    // A browser drops tabs and line breaks when it reads an address, so "/<tab>/evil.example" reads as "//evil.example".
    expect(safeRedirect(target)).toBe('/')
  })

  it.each(['/login', '/login?success=1', '/login/', '/register', '/register/index.html', '/forgot-password', '/forget-password?x=1'])(
    'does not send a signed-in person back to %s',
    (target) => {
      expect(safeRedirect(target)).toBe('/')
    },
  )

  it('uses the fallback it is given', () => {
    expect(safeRedirect(null, '/ledger')).toBe('/ledger')
    expect(safeRedirect('//evil.example', '/more')).toBe('/more')
  })
})
