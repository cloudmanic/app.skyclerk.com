//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { CURRENCIES, currenciesByName, currencyByCode, currencyName } from './currencies'

describe('currencies', () => {
  it('offers all 151 currencies, each code once', () => {
    expect(CURRENCIES).toHaveLength(151)
    expect(new Set(CURRENCIES.map((currency) => currency.code)).size).toBe(151)
  })

  it('gives every currency a three-letter code, a name and a locale', () => {
    for (const currency of CURRENCIES) {
      expect(currency.code).toMatch(/^[A-Z]{3}$/)
      expect(currency.name.trim()).toBe(currency.name)
      expect(currency.name).not.toBe('')
      expect(currency.locale).toMatch(/^[a-z]{2,3}(-[A-Z][a-z]{3})?-[A-Z]{2}$/)
    }
  })

  it('only holds pairs the browser can write money with', () => {
    for (const currency of CURRENCIES) {
      expect(() => new Intl.NumberFormat(currency.locale, { style: 'currency', currency: currency.code }).format(1234.56)).not.toThrow()
    }
  })

  it('runs from AED to ZMW', () => {
    expect(CURRENCIES[0].code).toBe('AED')
    expect(CURRENCIES.at(-1)?.code).toBe('ZMW')
  })

  it('finds a currency by its code', () => {
    expect(currencyByCode('USD')).toEqual({ code: 'USD', name: 'United States Dollar', locale: 'en-US' })
    expect(currencyByCode('EUR')?.locale).toBe('en-DE')
    expect(currencyByCode('XXX')).toBeUndefined()
    expect(currencyByCode(null)).toBeUndefined()
  })

  it('names a code, and falls back to the code itself', () => {
    expect(currencyName('GBP')).toBe('Pound Sterling')
    expect(currencyName('XBT')).toBe('XBT')
    expect(currencyName(undefined)).toBe('')
  })

  it('sorts by name for the picker without changing the list itself', () => {
    const sorted = currenciesByName()
    expect(sorted).toHaveLength(151)
    expect(sorted[0].name).toBe('Afghanistan Afghani')
    expect(sorted.map((currency) => currency.name)).toEqual([...sorted.map((currency) => currency.name)].sort((a, b) => a.localeCompare(b, 'en')))
    expect(CURRENCIES[0].code).toBe('AED')
  })
})
