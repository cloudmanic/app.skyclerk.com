//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { MIN_PASSWORD_LENGTH, passwordProblems } from './passwords'

describe('passwordProblems', () => {
  it('asks for a password when there is none', () => {
    expect(passwordProblems('', '')).toEqual({ password: 'Please choose a password.', confirm: null })
  })

  it('refuses a password shorter than the server allows', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(6)
    expect(passwordProblems('12345', '12345')).toEqual({ password: 'Your password needs at least 6 characters.', confirm: null })
  })

  it('compares the repeat once the password is long enough', () => {
    expect(passwordProblems('123456', '12345x')).toEqual({ password: null, confirm: 'Your passwords did not match each other.' })
    expect(passwordProblems('123', 'abc').confirm).toBeNull()
  })

  it('passes a good pair', () => {
    expect(passwordProblems('secret-1', 'secret-1')).toEqual({ password: null, confirm: null })
  })
})
