//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { cx } from './cx'

describe('cx', () => {
  it('joins the names with one space', () => {
    expect(cx('row', 'is-open')).toBe('row is-open')
  })

  it('drops everything that is empty', () => {
    expect(cx('row', false, null, undefined, '', 'last')).toBe('row last')
  })

  it('gives an empty string when nothing is left', () => {
    expect(cx()).toBe('')
    expect(cx(false, null, undefined)).toBe('')
  })
})
