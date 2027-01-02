//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { contrastWithWhite, readColor } from './color'

describe('readColor', () => {
  it.each([
    ['#2e6ea5', '#2e6ea5'],
    ['2e6ea5', '#2e6ea5'],
    [' #2E6EA5 ', '#2e6ea5'],
    ['#26a', '#2266aa'],
    ['26A', '#2266aa'],
  ])('reads %j as %s', (text, color) => {
    expect(readColor(text)).toBe(color)
  })

  it.each(['', '#', 'blue', '#2e6e', '#2e6ea', '#2e6ea5ff', '##2e6ea5', '#2g6ea5', '# 26a'])('finds no color in %j', (text) => {
    expect(readColor(text)).toBeNull()
  })
})

describe('contrastWithWhite', () => {
  it.each([
    ['#ffffff', 1],
    ['#000000', 21],
    ['#777777', 4.48],
    ['#ff0000', 4],
  ])('gives %s a contrast of %s', (color, contrast) => {
    expect(contrastWithWhite(color)).toBeCloseTo(contrast, 1)
  })
})
