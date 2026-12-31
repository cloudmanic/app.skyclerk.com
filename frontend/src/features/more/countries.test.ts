//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { COUNTRIES, DEFAULT_COUNTRY } from './countries'

describe('countries', () => {
  it('offers all 244 countries, each once', () => {
    expect(COUNTRIES).toHaveLength(244)
    expect(new Set(COUNTRIES).size).toBe(244)
  })

  it('has no empty or padded names', () => {
    for (const country of COUNTRIES) {
      expect(country).not.toBe('')
      expect(country.trim()).toBe(country)
    }
  })

  it('runs from Afghanistan to Zimbabwe', () => {
    expect(COUNTRIES[0]).toBe('Afghanistan')
    expect(COUNTRIES[1]).toBe('Åland Islands')
    expect(COUNTRIES.at(-1)).toBe('Zimbabwe')
  })

  it('keeps the names the server already stores', () => {
    expect(COUNTRIES).toContain("Cote D'ivoire")
    expect(COUNTRIES).toContain("Korea, Democratic People's Republic of")
    expect(COUNTRIES).toContain('Viet Nam')
  })

  it('starts a new contact in a country that is in the list', () => {
    expect(DEFAULT_COUNTRY).toBe('United States')
    expect(COUNTRIES).toContain(DEFAULT_COUNTRY)
  })
})
