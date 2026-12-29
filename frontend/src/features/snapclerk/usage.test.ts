//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { usageWords, wholeCount } from './usage'

describe('wholeCount', () => {
  it('keeps a whole number', () => {
    expect(wholeCount(3)).toBe(3)
    expect(wholeCount(0)).toBe(0)
  })

  it('cuts fractions and refuses anything that is no count', () => {
    expect(wholeCount(3.9)).toBe(3)
    expect(wholeCount(-2)).toBe(0)
    expect(wholeCount(Number.NaN)).toBe(0)
    expect(wholeCount(null)).toBe(0)
    expect(wholeCount(undefined)).toBe(0)
  })
})

describe('usageWords', () => {
  it('counts down from nothing used', () => {
    expect(usageWords(0, 100)).toEqual({ count: '0 of 100', rest: 'used this month.', note: '100 to go', more: null })
  })

  it('says how many are left', () => {
    expect(usageWords(3, 100)).toEqual({ count: '3 of 100', rest: 'used this month.', note: '97 to go', more: null })
  })

  it('still counts down with one left', () => {
    expect(usageWords(99, 100)).toMatchObject({ count: '99 of 100', note: '1 to go', more: null })
  })

  it('says so when the month is used up', () => {
    const words = usageWords(100, 100)
    expect(words.count).toBe('100 of 100')
    expect(words.note).toBe('all used')
    expect(words.more).toBe('That is all 100 for this month. The count starts again on the 1st.')
  })

  it('says by how much the month is over', () => {
    const words = usageWords(120, 100)
    expect(words.count).toBe('120 of 100')
    expect(words.note).toBe('20 over')
    expect(words.more).toBe('That is 20 more than the 100 a month includes. The count starts again on the 1st.')
  })

  it('groups the digits of big numbers', () => {
    expect(usageWords(1200, 5000)).toMatchObject({ count: '1,200 of 5,000', note: '3,800 to go' })
  })

  it('counts plain snaps for a plan without a limit', () => {
    expect(usageWords(1, null)).toEqual({ count: '1 snap', rest: 'used this month.', note: '', more: null })
    expect(usageWords(12, null)).toMatchObject({ count: '12 snaps', note: '' })
    expect(usageWords(12, 0)).toMatchObject({ count: '12 snaps', note: '' })
  })

  it('treats a broken count as nothing used', () => {
    expect(usageWords(undefined, 100)).toMatchObject({ count: '0 of 100', note: '100 to go' })
    expect(usageWords(-5, 100)).toMatchObject({ count: '0 of 100' })
  })
})
