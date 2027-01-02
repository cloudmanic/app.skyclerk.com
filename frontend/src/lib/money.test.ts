//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { renderHook } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { currencySymbol, decimalSeparator, DEFAULT_MONEY_FORMAT, formatCents, formatMoney, formatNumber, fromCents, hasCents, MINUS, MoneyFormatContext, parseAmount, roundTo, splitMoney, toCents, useCents, useMoney } from './money'

describe('formatMoney', () => {
  it('writes US dollars with cents by default', () => {
    expect(formatMoney(1234.5)).toBe('$1,234.50')
  })

  it('writes a loss with a true minus sign and no plus on a gain', () => {
    expect(formatMoney(-50)).toBe(`${MINUS}$50.00`)
    expect(formatMoney(50)).toBe('$50.00')
  })

  it('writes both signs when asked, and none on zero', () => {
    expect(formatMoney(35, { sign: 'both' })).toBe('+$35.00')
    expect(formatMoney(-35, { sign: 'both' })).toBe(`${MINUS}$35.00`)
    expect(formatMoney(0, { sign: 'both' })).toBe('$0.00')
  })

  it('writes no sign when asked', () => {
    expect(formatMoney(-35, { sign: 'none' })).toBe('$35.00')
  })

  it('leaves the cents out when asked', () => {
    expect(formatMoney(2176.12, { cents: false })).toBe('$2,176')
  })

  it('follows the currency and locale of the business', () => {
    const text = formatMoney(1234.56, { format: { currency: 'EUR', locale: 'de-DE' } })
    expect(text).toContain('1.234,56')
    expect(text).toContain('€')
  })

  it('falls back to US dollars for a currency or locale that does not exist', () => {
    expect(formatMoney(5, { format: { currency: 'NOPE', locale: 'en-US' } })).toBe('$5.00')
    expect(formatMoney(5, { format: { currency: 'USD', locale: 'not a locale' } })).toBe('$5.00')
    expect(formatMoney(5, { format: { currency: '', locale: '' } })).toBe('$5.00')
  })

  it('writes zero for an amount that is not a number', () => {
    expect(formatMoney(Number.NaN)).toBe('$0.00')
    expect(formatMoney(Number.POSITIVE_INFINITY, { sign: 'both' })).toBe('$0.00')
  })

  it('gives no sign to an amount that rounds to zero', () => {
    expect(formatMoney(-0.004)).toBe('$0.00')
    expect(formatMoney(0.004, { sign: 'both' })).toBe('$0.00')
    expect(formatMoney(-0.4, { cents: false })).toBe('$0')
    expect(formatMoney(-0, { sign: 'both' })).toBe('$0.00')
  })

  it('keeps the sign of an amount that rounds to a cent', () => {
    expect(formatMoney(-0.005)).toBe(`${MINUS}$0.01`)
    expect(formatMoney(-0.6, { cents: false, sign: 'both' })).toBe(`${MINUS}$1`)
  })

  it('puts the sign in front of the whole amount, whatever side the currency is on', () => {
    const text = formatMoney(-1234.56, { format: { currency: 'EUR', locale: 'de-DE' }, sign: 'both' })
    expect(text.startsWith(`${MINUS}1.234,56`)).toBe(true)
    expect(text.endsWith('€')).toBe(true)
  })

  it('writes a currency that has no cents without any', () => {
    expect(formatMoney(1234.56, { format: { currency: 'JPY', locale: 'en-US' } })).toBe('¥1,235')
  })

  it('writes large amounts with every group of digits', () => {
    expect(formatMoney(1234567.891)).toBe('$1,234,567.89')
  })
})

describe('currencySymbol', () => {
  it('returns the sign of the currency', () => {
    expect(currencySymbol()).toBe('$')
    expect(currencySymbol({ currency: 'GBP', locale: 'en-GB' })).toBe('£')
    expect(currencySymbol({ currency: 'EUR', locale: 'de-DE' })).toBe('€')
  })

  it('returns the dollar sign for a currency that does not exist', () => {
    expect(currencySymbol({ currency: 'NOPE', locale: 'en-US' })).toBe('$')
  })
})

describe('formatNumber', () => {
  it('writes the decimals it is asked for, the way the locale does', () => {
    expect(formatNumber(8, 'en-US', 2, 2)).toBe('8.00')
    expect(formatNumber(1234.5, 'en-US', 0, 2)).toBe('1,234.5')
    expect(formatNumber(1234.5, 'de-DE', 2, 2)).toBe('1.234,50')
  })

  it('leaves out the marks between thousands when asked', () => {
    expect(formatNumber(1234567, 'en-US', 0, 0, false)).toBe('1234567')
    expect(formatNumber(1234.5, 'de-CH', 2, 2, false)).toBe('1234.50')
  })

  it('uses the digits that a number field can read', () => {
    expect(formatNumber(12, 'ar-EG', 0, 0)).toBe('12')
  })

  it('falls back to American numbers for a locale this browser does not know', () => {
    expect(formatNumber(1234.5, 'not a locale', 2, 2)).toBe('1,234.50')
  })
})

describe('splitMoney', () => {
  it('keeps the digits apart from what is around them', () => {
    const parts = splitMoney(`${MINUS}$2,176.12`)
    expect(Object.values(parts).join('')).toBe(`${MINUS}$2,176.12`)
  })

  it('parts the cents from the whole units', () => {
    expect(splitMoney('$2,176.12')).toEqual({ whole: '$2,176', cents: '.12', symbol: '' })
    expect(splitMoney(`${MINUS}$0.05`)).toEqual({ whole: `${MINUS}$0`, cents: '.05', symbol: '' })
    expect(splitMoney('+$35.00')).toEqual({ whole: '+$35', cents: '.00', symbol: '' })
  })

  it('parts the cents where a comma stands before them and the symbol comes last', () => {
    expect(splitMoney('2.176,12\u00a0€')).toEqual({ whole: '2.176', cents: ',12', symbol: '\u00a0€' })
  })

  it('parts the cents when the symbol after them has a dot of its own', () => {
    expect(splitMoney('1.234,56 kr.')).toEqual({ whole: '1.234', cents: ',56', symbol: ' kr.' })
    expect(splitMoney('1234,56 лв.')).toEqual({ whole: '1234', cents: ',56', symbol: ' лв.' })
  })

  it.each(['$2,176', '2.176\u00a0€', '¥1,235', '$12', 'KWD 1,234.567', '12 kr.', 'Rs.12', '$1.5', ''])('leaves %j whole, because it has no cents', (text) => {
    expect(splitMoney(text)).toEqual({ whole: text, cents: '', symbol: '' })
  })

  it.each([
    ['USD', 'en-US'],
    ['EUR', 'de-DE'],
    ['EUR', 'fr-FR'],
    ['GBP', 'en-GB'],
    ['CAD', 'fr-CA'],
    ['CHF', 'de-CH'],
    ['DKK', 'da-DK'],
    ['SEK', 'sv-SE'],
    ['BGN', 'bg-BG'],
    ['INR', 'en-IN'],
    ['BRL', 'pt-BR'],
    ['MXN', 'es-MX'],
  ])('finds the cents of %s as %s writes them, and loses nothing', (currency, locale) => {
    const text = formatMoney(-1234567.89, { format: { currency, locale }, sign: 'both' })
    const parts = splitMoney(text)
    expect(parts.cents).toMatch(/^[.,]89$/)
    expect(parts.whole + parts.cents + parts.symbol).toBe(text)
    expect(splitMoney(formatMoney(1234567.89, { format: { currency, locale }, cents: false })).cents).toBe('')
  })
})

describe('decimalSeparator', () => {
  it('knows the mark each locale uses before the cents', () => {
    expect(decimalSeparator('en-US')).toBe('.')
    expect(decimalSeparator('de-DE')).toBe(',')
    expect(decimalSeparator('not a locale')).toBe('.')
  })

  it('gives a mark that an amount can be read back with, in a locale with digits of its own', () => {
    for (const locale of ['ar-EG', 'fa-IR', 'ps-AF']) expect(parseAmount(`12${decimalSeparator(locale)}50`, locale)).toBe(12.5)
  })
})

describe('parseAmount', () => {
  it.each([
    ['100', 100],
    ['12.5', 12.5],
    ['1,234.56', 1234.56],
    ['1.234,56', 1234.56],
    ['12,50', 12.5],
    ['0,5', 0.5],
    ['$1,234', 1234],
    ['1,234', 1234],
    [' 45.00 ', 45],
    ['.5', 0.5],
  ])('reads %s as %d', (text, value) => {
    expect(parseAmount(text)).toBe(value)
  })

  it('reads a lone mark before three digits the way the locale writes thousands', () => {
    expect(parseAmount('1.234', 'en-US')).toBe(1.234)
    expect(parseAmount('1.234', 'de-DE')).toBe(1234)
    expect(parseAmount('1,234', 'de-DE')).toBe(1.234)
  })

  it('drops a sign, because the kind of entry decides the sign', () => {
    expect(parseAmount('-5')).toBe(5)
  })

  it('returns NaN for text with no number in it', () => {
    expect(parseAmount('')).toBeNaN()
    expect(parseAmount('abc')).toBeNaN()
    expect(parseAmount('$')).toBeNaN()
    expect(parseAmount('.')).toBeNaN()
    expect(parseAmount(',')).toBeNaN()
    expect(parseAmount('-')).toBeNaN()
  })

  it.each([
    ['1,234,567', 1234567],
    ['1.234.567', 1234567],
    ['1,234,567.89', 1234567.89],
    ['1.234.567,89', 1234567.89],
    ['12.', 12],
    ['12,', 12],
    ['0.05', 0.05],
    ['0,05', 0.05],
    ['00012.50', 12.5],
    ['12.345', 12.345],
    ['1.2345', 1.2345],
    ['1 234,56', 1234.56],
    ['1\u00a0234,56\u00a0€', 1234.56],
    ['1\u2019234.56', 1234.56],
    ['€ 99,-', 99],
    ['(45.00)', 45],
    ['USD 1,000', 1000],
    ['0', 0],
    ['0.00', 0],
  ])('also reads %j as %d', (text, value) => {
    expect(parseAmount(text)).toBe(value)
  })

  it('reads what the account\'s own format writes', () => {
    for (const format of [DEFAULT_MONEY_FORMAT, { currency: 'EUR', locale: 'de-DE' }, { currency: 'EUR', locale: 'fr-FR' }, { currency: 'CHF', locale: 'de-CH' }, { currency: 'INR', locale: 'en-IN' }, { currency: 'DKK', locale: 'da-DK' }]) {
      for (const amount of [0.5, 12.34, 999.99, 1234, 1234.5, 1234567.89]) {
        expect(parseAmount(formatMoney(amount, { format }), format.locale)).toBe(amount)
      }
    }
  })

  it('is not thrown off by a currency that is written with a dot', () => {
    expect(parseAmount('12,50 kr.', 'da-DK')).toBe(12.5)
    expect(parseAmount('1.234,56 kr.', 'da-DK')).toBe(1234.56)
    expect(parseAmount('Rs.12')).toBe(12)
    expect(parseAmount('1234,56 лв.', 'bg-BG')).toBe(1234.56)
  })

  it('reads a thousands mark in a whole amount the way the locale writes it', () => {
    expect(parseAmount('1,234', 'en-US')).toBe(1234)
    expect(parseAmount('12,345', 'en-US')).toBe(12345)
    expect(parseAmount('1.234 €', 'de-DE')).toBe(1234)
  })

  it('uses the United States way for a locale that does not exist', () => {
    expect(parseAmount('1,234', 'not a locale')).toBe(1234)
    expect(parseAmount('1.234', 'not a locale')).toBe(1.234)
  })

  it('returns NaN for a number too big to hold', () => {
    expect(parseAmount('9'.repeat(400))).toBeNaN()
  })
})

describe('useMoney', () => {
  /** Puts a hook inside an account that shows its money in euros the German way. */
  function inGermany({ children }: { children: ReactNode }) {
    return createElement(MoneyFormatContext.Provider, { value: { currency: 'EUR', locale: 'de-DE' } }, children)
  }

  it('writes US dollars when no account is on screen', () => {
    const { result } = renderHook(() => useMoney())
    expect(result.current(1234.5)).toBe('$1,234.50')
    expect(result.current(-5, { sign: 'both' })).toBe(`${MINUS}$5.00`)
  })

  it('writes amounts in the format of the account on screen', () => {
    const { result } = renderHook(() => useMoney(), { wrapper: inGermany })
    expect(result.current(1234.5)).toContain('1.234,50')
    expect(result.current(1234.5)).toContain('€')
    expect(result.current(1234.5, { cents: false })).toContain('1.235')
    expect(result.current(35, { sign: 'both' }).startsWith('+')).toBe(true)
  })
})

describe('toCents', () => {
  it.each([
    [1.005, 101],
    [0.1 + 0.2, 30],
    [-12.345, -1235],
    [12.345, 1235],
    [0, 0],
    [9999999.99, 999999999],
    [1e-7, 0],
    [-0.001, 0],
  ])('turns %d into %d whole cents', (amount, cents) => {
    expect(toCents(amount)).toBe(cents)
  })

  it('goes back to the same amount', () => {
    for (const amount of [0, 0.01, 1.1, 19.99, 1234.56, -4.35]) expect(fromCents(toCents(amount))).toBe(amount)
  })

  it('stays not a number', () => {
    expect(toCents(Number.NaN)).toBeNaN()
  })
})

describe('roundTo', () => {
  it.each([
    [8.255, 2, 8.26],
    [-8.255, 2, -8.26],
    [2.5, 0, 3],
    [-0.4, 0, 0],
    [1.25, 1, 1.3],
    [7, 2, 7],
  ])('rounds %d to %d decimals as %d', (value, decimals, rounded) => {
    expect(roundTo(value, decimals)).toBe(rounded)
  })
})

describe('hasCents', () => {
  it('knows the currencies that are written without them', () => {
    expect(hasCents()).toBe(true)
    expect(hasCents({ currency: 'EUR', locale: 'de-DE' })).toBe(true)
    expect(hasCents({ currency: 'JPY', locale: 'ja-JP' })).toBe(false)
  })
})

describe('formatCents', () => {
  it('writes whole cents as money', () => {
    expect(formatCents(1235)).toBe('$12.35')
    expect(formatCents(0)).toBe('$0.00')
    expect(formatCents(999999999)).toBe('$9,999,999.99')
    expect(formatCents(123450, { format: { currency: 'EUR', locale: 'de-DE' } })).toMatch(/^1\.234,50\s€$/)
  })

  it('writes a negative amount with the true minus sign', () => {
    expect(formatCents(-500)).toBe(`${MINUS}$5.00`)
  })
})

describe('useCents', () => {
  it('writes whole cents in the format of the account on screen', () => {
    const dollars = renderHook(() => useCents())
    expect(dollars.result.current(1235)).toBe('$12.35')
    expect(dollars.result.current(123450, { cents: false })).toBe(formatMoney(1234.5, { cents: false }))
    const euros = renderHook(() => useCents(), {
      wrapper: ({ children }: { children: ReactNode }) => createElement(MoneyFormatContext.Provider, { value: { currency: 'EUR', locale: 'de-DE' } }, children),
    })
    expect(euros.result.current(123450)).toMatch(/^1\.234,50\s€$/)
  })
})
