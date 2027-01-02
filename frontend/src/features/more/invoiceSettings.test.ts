//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { invoiceSettingsFixture } from '../../api/testing'
import { contrastWithWhite } from '../../lib/color'
import { ACCENT_COLORS, changedSettings, digitOptions, nextInvoiceNumber, onTopDetail, prefixProblem, type SettingsDraft } from './invoiceSettings'

const DOLLARS = { currency: 'USD', locale: 'en-US' }

/** Builds a draft that differs from the stored settings in the given fields. */
function draft(changes: Partial<SettingsDraft> = {}): SettingsDraft {
  return { ...invoiceSettingsFixture(), ...changes }
}

describe('ACCENT_COLORS', () => {
  it.each(ACCENT_COLORS)('$name can be read as small text on white paper', ({ value }) => {
    expect(contrastWithWhite(value)).toBeGreaterThanOrEqual(4.5)
  })
})

describe('digitOptions', () => {
  it('offers one to eight digits, and more only where more is stored', () => {
    expect(digitOptions(4).map((option) => option.label)).toEqual(['As short as possible', ...[2, 3, 4, 5, 6, 7, 8].map((count) => `At least ${count}`)])
    expect(digitOptions(10).at(-1)).toEqual({ value: 10, label: 'At least 10' })
  })
})

describe('prefixProblem', () => {
  it('refuses a digit at the end, which would run into the number', () => {
    expect(prefixProblem('2027')).toBe('End with a letter or a sign, such as HS- or 2027-.')
    for (const prefix of ['', 'HS-', '2027-', 'INV', 'INV ']) expect(prefixProblem(prefix)).toBeNull()
  })
})

describe('nextInvoiceNumber', () => {
  it.each<[Partial<SettingsDraft>, string | null]>([
    [{}, 'HS-0043'],
    [{ number_prefix: '  INV-' }, 'INV-0043'],
    [{ number_prefix: '', next_number: 1 }, '0001'],
    [{ number_padding: 1 }, 'HS-43'],
    [{ next_number: 123456 }, 'HS-123456'],
    [{ next_number: null }, null],
    [{ number_prefix: 'HS2' }, null],
  ])('with %j is %s', (changes, number) => {
    expect(nextInvoiceNumber(draft(changes))).toBe(number)
  })

  it('agrees with the server about the stored settings', () => {
    const stored = invoiceSettingsFixture()
    expect(nextInvoiceNumber(stored)).toBe(stored.next_invoice_number)
  })
})

describe('changedSettings', () => {
  it.each<[string, Partial<SettingsDraft>, object]>([
    ['nothing', {}, {}],
    ['what was typed back', { default_subject: '', next_number: 43 }, {}],
    ['one field', { default_terms: 'net_15' }, { default_terms: 'net_15' }],
    ['a switch and a 0', { default_tax_percent: 0, default_discount_percent: null }, { default_tax_percent: 0 }],
    ['a blank percentage as 0', { default_tax_percent: null }, { default_tax_percent: 0 }],
    ['the number without the prefix', { next_number: 50 }, { next_number: 50 }],
    ['the prefix always with the number', { number_prefix: ' INV-' }, { number_prefix: 'INV-', next_number: 43 }],
    ['no prefix that differs only in the spaces before it', { number_prefix: ' HS-' }, {}],
    ['the id of a category', { income_category: { id: 7, name: 'Consulting' } }, { income_category_id: 7 }],
    [
      'a second tax',
      { default_tax2_name: 'PST', default_tax2_percent: 7, tax2_compound: true },
      { default_tax2_name: 'PST', default_tax2_percent: 7, tax2_compound: true },
    ],
    ['no second tax without a first', { default_tax_percent: 0, default_tax2_name: 'PST', default_tax2_percent: 7, tax2_compound: true }, { default_tax_percent: 0 }],
  ])('has %s', (_what, changes, sent) => {
    expect(changedSettings(invoiceSettingsFixture(), draft(changes))).toEqual(sent)
  })
})

describe('onTopDetail', () => {
  const both = (first: number | null, second: number | null) => draft({ default_tax_percent: first, default_tax2_percent: second })

  it('shows the difference with an amount', () => {
    expect(onTopDetail(both(5, 7), DOLLARS)).toBe('On $100.00 with 5% and 7%, the second tax is $7.35, not $7.00.')
    expect(onTopDetail(both(8.25, 7.125), DOLLARS)).toBe('On $100.00 with 8.25% and 7.125%, the second tax is $7.71, not $7.13.')
  })

  it('writes it the way the business does', () => {
    expect(onTopDetail(both(5, 9.975), { currency: 'EUR', locale: 'de-DE' }).replaceAll('\u00a0', ' ')).toBe('On 100,00 € with 5% and 9,975%, the second tax is 10,47 €, not 9,98 €.')
    expect(onTopDetail(both(5, 7), { currency: 'JPY', locale: 'en-US' })).toBe('On ¥10,000 with 5% and 7%, the second tax is ¥735, not ¥700.')
  })

  it.each([
    [5, 0],
    [5, null],
    [null, 7],
    [0.01, 0.01],
  ])('says it in words for %s and %s', (first, second) => {
    expect(onTopDetail(both(first, second), DOLLARS)).toBe('The second tax is then charged on the amount plus the first tax.')
  })
})
