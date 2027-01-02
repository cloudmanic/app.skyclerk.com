//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { createContext, useContext } from 'react'

/** The currency and number format an account shows its money in. The user picks them together. */
export interface MoneyFormat {
  currency: string
  locale: string
}

/** Which signs an amount shows. */
export type MoneySign =
  /** A plus on gains and a minus on losses, as in a ledger row. */
  | 'both'
  /** Only the minus, as in a total. */
  | 'negative'
  /** None, where a label or colour already says which way the money went. */
  | 'none'

export const DEFAULT_MONEY_FORMAT: MoneyFormat = { currency: 'USD', locale: 'en-US' }

/** A true minus sign, which is as wide as a plus and lines up in a column of figures. */
export const MINUS = '\u2212'

const formatters = new Map<string, Intl.NumberFormat>()

/**
 * Returns the number formatter for a currency, a locale and a count of decimals. Building one is slow,
 * and a ledger asks for the same one hundreds of times, so each is built once.
 */
function formatter(format: MoneyFormat, cents: boolean): Intl.NumberFormat {
  const key = `${format.locale}|${format.currency}|${cents}`
  let found = formatters.get(key)
  if (!found) {
    const options: Intl.NumberFormatOptions = { style: 'currency', currency: format.currency }
    if (!cents) options.maximumFractionDigits = 0
    try {
      found = new Intl.NumberFormat(format.locale, options)
    } catch {
      // An account can hold a currency or locale this browser does not know. Dollars still read better than a crash.
      found = new Intl.NumberFormat(DEFAULT_MONEY_FORMAT.locale, { ...options, currency: DEFAULT_MONEY_FORMAT.currency })
    }
    formatters.set(key, found)
  }
  return found
}

interface MoneyOptions {
  format?: MoneyFormat
  sign?: MoneySign
  /** `false` rounds to whole units, for charts and tight places. */
  cents?: boolean
}

/**
 * Writes an amount in the account's currency and number format, such as "+$1,234.56" or "−1.234,56 €".
 * An amount that rounds to zero gets no sign.
 */
export function formatMoney(amount: number, { format = DEFAULT_MONEY_FORMAT, sign = 'negative', cents = true }: MoneyOptions = {}): string {
  const value = Number.isFinite(amount) ? amount : 0
  const style = formatter(format, cents)
  const text = style.format(Math.abs(value))
  if (sign === 'none' || text === style.format(0)) return text
  if (value < 0) return MINUS + text
  return sign === 'both' ? `+${text}` : text
}

/**
 * Returns the currency symbol of a format, such as "$", for the front of an amount field.
 */
export function currencySymbol(format: MoneyFormat = DEFAULT_MONEY_FORMAT): string {
  const part = formatter(format, true)
    .formatToParts(0)
    .find((piece) => piece.type === 'currency')
  return part?.value ?? '$'
}

/**
 * Says whether a currency is written with cents. Yen, for one, is not.
 */
export function hasCents(format: MoneyFormat = DEFAULT_MONEY_FORMAT): boolean {
  return (formatter(format, true).resolvedOptions().maximumFractionDigits ?? 2) > 0
}

/**
 * Writes a number that is not money, such as a quantity, the way a person in this locale types it. Give the least and
 * the most decimals it may have, and `false` to leave out the marks between thousands.
 */
export function formatNumber(value: number, locale: string, least: number, most: number, groups: boolean = true): string {
  // A number field must be able to read what it writes, and it reads only these digits.
  const options: Intl.NumberFormatOptions = { minimumFractionDigits: least, maximumFractionDigits: most, numberingSystem: 'latn', useGrouping: groups }
  try {
    return new Intl.NumberFormat(locale, options).format(value)
  } catch {
    // A business can have a locale that this browser does not know.
    return new Intl.NumberFormat(DEFAULT_MONEY_FORMAT.locale, options).format(value)
  }
}

/** The parts of a written amount, so the cents can be drawn raised beside the whole units. */
export interface MoneyParts {
  whole: string
  cents: string
  /** A currency symbol that follows the digits, as in "2.176,12 €". */
  symbol: string
}

/**
 * Parts the cents from the rest: "$2,176.12" gives "$2,176" and ".12". Money without cents stays whole.
 */
export function splitMoney(text: string): MoneyParts {
  // The cents are the last digits of the text. A symbol after them can hold a dot of its own, as "kr." does.
  const found = /^(.*\d)([.,]\d{2})(\D*)$/s.exec(text)
  if (!found) return { whole: text, cents: '', symbol: '' }
  return { whole: found[1], cents: found[2], symbol: found[3] }
}

/**
 * Returns the character a locale writes before the cents: "." in the United States, "," in most of Europe. It is the
 * mark that goes with the digits 0 to 9. Arabic digits have another one, which `parseAmount` cannot read.
 */
export function decimalSeparator(locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { numberingSystem: 'latn' }).formatToParts(1.5).find((part) => part.type === 'decimal')?.value ?? '.'
  } catch {
    return '.'
  }
}

/**
 * Reads a typed amount such as "1,234.56" or "1.234,56" and returns it without a sign, because the screen
 * decides between income and expense. Text that is not a number gives NaN.
 *
 * When both a dot and a comma are typed, the last one is the decimal mark. A lone mark followed by one or two digits
 * is a decimal mark. Only "1.234" and "1,234" can be read two ways, and there the account's locale decides.
 */
export function parseAmount(text: string, locale: string = DEFAULT_MONEY_FORMAT.locale): number {
  // A currency written as letters and a dot, such as "kr.", is dropped first, so its dot is not read as a decimal mark.
  const clean = text.replace(/\p{L}+\./gu, '').replace(/[^\d.,]/g, '')
  if (!/\d/.test(clean)) return Number.NaN
  const lastDot = clean.lastIndexOf('.')
  const lastComma = clean.lastIndexOf(',')
  let decimal = ''
  if (lastDot >= 0 && lastComma >= 0) {
    decimal = lastDot > lastComma ? '.' : ','
  } else if (lastDot >= 0 || lastComma >= 0) {
    const mark = lastDot >= 0 ? '.' : ','
    const isAlone = clean.indexOf(mark) === clean.lastIndexOf(mark)
    const digitsAfter = clean.length - 1 - clean.lastIndexOf(mark)
    if (isAlone && digitsAfter !== 3) decimal = mark
    else if (isAlone && decimalSeparator(locale) === mark) decimal = mark
  }
  const whole = decimal ? clean.slice(0, clean.lastIndexOf(decimal)) : clean
  const cents = decimal ? clean.slice(clean.lastIndexOf(decimal) + 1) : ''
  const value = Number.parseFloat(`${whole.replace(/[.,]/g, '') || '0'}.${cents || '0'}`)
  return Number.isFinite(value) ? value : Number.NaN
}

/**
 * Moves the decimal point of a number by moving it in the written text. `1.005 * 100` is 100.49999999999999,
 * because 1.005 cannot be held exactly; "1.005e2" is read as the 100.5 a person means.
 */
function movePoint(value: number, places: number): number {
  const [digits, exponent = '0'] = String(value).split('e')
  return Number(`${digits}e${Number(exponent) + places}`)
}

/**
 * Rounds a number to a count of decimals, half away from zero, the way people round money.
 */
export function roundTo(value: number, decimals: number): number {
  const size = movePoint(Math.round(movePoint(Math.abs(value), decimals)), -decimals)
  return value < 0 && size !== 0 ? -size : size
}

/**
 * Turns a decimal amount into whole cents, half away from zero: 12.345 gives 1235. The API for time and
 * invoices holds all money in cents, because whole numbers add up without an error.
 */
export function toCents(amount: number): number {
  return movePoint(roundTo(amount, 2), 2)
}

/**
 * Turns whole cents into a decimal amount: 1235 gives 12.35. Use it only to write an amount or to fill the ledger.
 */
export function fromCents(cents: number): number {
  return cents / 100
}

/**
 * Writes whole cents as money, such as "$12.35". It takes the same options as `formatMoney`.
 */
export function formatCents(cents: number, options?: MoneyOptions): string {
  return formatMoney(fromCents(cents), options)
}

/** The money format of the account on screen. Components read it instead of taking it as a prop. */
export const MoneyFormatContext = createContext<MoneyFormat>(DEFAULT_MONEY_FORMAT)

/**
 * Returns a function that writes amounts in the format of the account on screen.
 */
export function useMoney(): (amount: number, options?: Omit<MoneyOptions, 'format'>) => string {
  const format = useContext(MoneyFormatContext)
  return (amount, options) => formatMoney(amount, { ...options, format })
}

/**
 * Returns a function that writes whole cents in the format of the account on screen.
 */
export function useCents(): (cents: number, options?: Omit<MoneyOptions, 'format'>) => string {
  const format = useContext(MoneyFormatContext)
  return (cents, options) => formatCents(cents, { ...options, format })
}
