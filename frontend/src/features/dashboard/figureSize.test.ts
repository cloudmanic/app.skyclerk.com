//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { figureSize, figureWidth } from './figureSize'

describe('figureWidth', () => {
  it('counts digits as cells, marks as narrow and the cents as small', () => {
    // "$" 0.6, four digits 2.48, "," 0.3; ".12" at 39 percent; the swipe's reach 0.4.
    expect(figureWidth('$2,176.12')).toBeCloseTo(0.6 + 2.48 + 0.3 + (0.3 + 1.24) * 0.39 + 0.4)
  })

  it('grows with the amount', () => {
    expect(figureWidth('$112,176.12')).toBeGreaterThan(figureWidth('$2,176.12'))
    expect(figureWidth('$2,176.12')).toBeGreaterThan(figureWidth('$6.12'))
  })

  it('counts a symbol that follows the digits', () => {
    expect(figureWidth('2.176,12 €')).toBeGreaterThan(figureWidth('2.176,12'))
  })

  it('takes money without cents', () => {
    expect(figureWidth('¥2,176')).toBeCloseTo(0.6 + 2.48 + 0.3 + 0.4)
  })
})

describe('figureSize', () => {
  it('is a size between the smallest and the largest that follows the column', () => {
    expect(figureSize('$6.12', 82)).toBe(`clamp(30px, calc(100cqw / ${figureWidth('$6.12').toFixed(2)}), 82px)`)
    expect(figureSize('$6.12', 60, 24)).toMatch(/^clamp\(24px, calc\(100cqw \/ \d+\.\d\d\), 60px\)$/)
  })
})
