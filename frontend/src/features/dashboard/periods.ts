//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { NameAmount, PnlPeriod } from '../../api/types'
import { toDayString } from '../../lib/dates'
import type { DayRange } from './ranges'

/** How many months the profit trend covers: this month and the twelve before it. */
export const TREND_LENGTH = 13

/** How many months the bar chart shows. */
export const CHART_LENGTH = 12

/** How many expense categories "Where it went" lists. */
export const TOP_EXPENSES = 5

/** The stretch of time the headline adds up. */
export type Span = 'month' | 'quarter' | 'year'

/** The stretches in the order the chooser shows them. */
export const SPANS: Span[] = ['month', 'quarter', 'year']

/** One month of the books. A month nothing was booked in is all zeros. */
export interface MonthTotals {
  /** "2026-12", as the server names the month. */
  key: string
  year: number
  /** 1 to 12. */
  month: number
  income: number
  /** What went out, as an amount above zero. */
  expense: number
  /** Below zero for a loss. */
  profit: number
}

/** Income, expenses (above zero) and profit of a stretch of time. */
export interface Totals {
  income: number
  expense: number
  profit: number
}

/** Everything the Dashboard shows, worked out from what the server sent. */
export interface Books {
  year: number
  /** Every month from the start of the trend to the end of this year, oldest first. */
  months: MonthTotals[]
  /** The last thirteen months, oldest first, ending with the current one. */
  trend: MonthTotals[]
  /** This year's largest expense categories, largest first, as amounts above zero. */
  topExpenses: NameAmount[]
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/**
 * Rounds money to cents. The server adds amounts up as floating-point numbers and sends sums such as
 * 1200.1000000000001.
 */
export function roundCents(amount: number): number {
  const cents = Math.round((Number.isFinite(amount) ? amount : 0) * 100) / 100
  // A sum that rounds to nothing must not read as "minus zero".
  return cents === 0 ? 0 : cents
}

/**
 * Reads the stretch of time from the address. Anything unknown is the year, which the Dashboard opens with.
 */
export function parseSpan(value: string | null | undefined): Span {
  return value === 'month' || value === 'quarter' ? value : 'year'
}

/**
 * Names a month the way the server does, such as "2026-12". A month index outside 0 to 11 rolls into the
 * year before or after, so "eleven months before January" needs no special case.
 */
export function monthKey(year: number, monthIndex: number): string {
  const first = new Date(year, monthIndex, 1)
  return `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}`
}

/**
 * Returns the days to ask the server for: twelve months back for the trend, and on to the end of this year so
 * the year's total agrees with the ledger's.
 */
export function dashboardRange(today: Date = new Date()): DayRange {
  const start = new Date(today.getFullYear(), today.getMonth() - (TREND_LENGTH - 1), 1)
  return { start: toDayString(start), end: yearRange(today).end }
}

/**
 * Returns the whole of this year, which is what the headline and "Where it went" cover.
 */
export function yearRange(today: Date = new Date()): DayRange {
  return { start: toDayString(new Date(today.getFullYear(), 0, 1)), end: toDayString(new Date(today.getFullYear(), 11, 31)) }
}

/**
 * Returns one row for each month from the first to the last, oldest first. The server leaves out months
 * without entries, which would make a chart skip them.
 */
export function everyMonth(firstKey: string, lastKey: string, rows: PnlPeriod[]): MonthTotals[] {
  const known = new Map<string, PnlPeriod>()
  for (const row of rows) if (!known.has(row.date)) known.set(row.date, row)
  const [startYear, startMonth] = firstKey.split('-').map(Number)
  const months: MonthTotals[] = []
  if (!Number.isInteger(startYear) || !Number.isInteger(startMonth) || !/^\d{4}-\d{2}$/.test(lastKey)) return months
  for (let step = 0; step < 1200; step++) {
    const key = monthKey(startYear, startMonth - 1 + step)
    if (key > lastKey) break
    const row = known.get(key)
    months.push({
      key,
      year: Number(key.slice(0, 4)),
      month: Number(key.slice(5)),
      income: roundCents(row?.income ?? 0),
      expense: roundCents(-(row?.expense ?? 0)),
      profit: roundCents(row?.profit ?? 0),
    })
  }
  return months
}

/**
 * Builds the Dashboard's numbers from the monthly totals and this year's categories.
 */
export function buildBooks(rows: PnlPeriod[], categories: NameAmount[], today: Date = new Date()): Books {
  const range = dashboardRange(today)
  const current = monthKey(today.getFullYear(), today.getMonth())
  const months = everyMonth(range.start.slice(0, 7), range.end.slice(0, 7), rows)
  const topExpenses = categories
    .filter((row) => row.amount < 0)
    .sort((a, b) => a.amount - b.amount || a.name.localeCompare(b.name))
    .slice(0, TOP_EXPENSES)
    .map((row) => ({ name: row.name, amount: roundCents(-row.amount) }))
  return { year: today.getFullYear(), months, trend: months.filter((month) => month.key <= current).slice(-TREND_LENGTH), topExpenses }
}

/**
 * Adds months up.
 */
export function sumMonths(months: MonthTotals[]): Totals {
  return {
    income: roundCents(months.reduce((sum, month) => sum + month.income, 0)),
    expense: roundCents(months.reduce((sum, month) => sum + month.expense, 0)),
    profit: roundCents(months.reduce((sum, month) => sum + month.profit, 0)),
  }
}

/**
 * Returns the totals of the current month, quarter or year.
 */
export function spanTotals(books: Books, span: Span): Totals {
  const current = books.trend[books.trend.length - 1]
  if (!current) return { income: 0, expense: 0, profit: 0 }
  const thisYear = books.months.filter((month) => month.year === current.year)
  if (span === 'month') return sumMonths([current])
  if (span === 'year') return sumMonths(thisYear)
  const quarter = Math.floor((current.month - 1) / 3)
  return sumMonths(thisYear.filter((month) => Math.floor((month.month - 1) / 3) === quarter))
}

/**
 * Returns how the headline starts: "You made", "You lost", or "You broke even" when there is no figure to show.
 */
export function lead(profit: number): string {
  return profit > 0 ? 'You made' : profit < 0 ? 'You lost' : 'You broke even'
}

/**
 * Returns how the headline ends, such as "this year."
 */
export function spanWords(span: Span): string {
  return `this ${span}.`
}

/**
 * Returns the whole headline as one sentence, as a screen reader says it: "You made $2,176.12 this year."
 * `money` writes an amount without a sign.
 */
export function headline(profit: number, span: Span, money: (amount: number) => string): string {
  if (profit === 0) return `${lead(profit)} ${spanWords(span)}`
  return `${lead(profit)} ${money(Math.abs(profit))} ${spanWords(span)}`
}

/**
 * Says whether anything was booked in a month.
 */
export function hasEntries(month: MonthTotals): boolean {
  return month.income !== 0 || month.expense !== 0
}

/**
 * Returns a month's name, such as "December". English, like every date the app writes.
 */
export function monthName(month: MonthTotals): string {
  return MONTH_NAMES[month.month - 1] ?? ''
}

/**
 * Returns "D", for the foot of a chart with many months.
 */
export function monthLetter(month: MonthTotals): string {
  return monthName(month).slice(0, 1)
}

/**
 * Returns "December 2026", for the head of a readout.
 */
export function monthAndYear(month: MonthTotals): string {
  return `${monthName(month)} ${month.year}`
}

/**
 * Returns the position of the month with the highest gain, or nothing when no month gained.
 */
export function bestMonth(months: MonthTotals[]): number | null {
  let best: number | null = null
  months.forEach((month, index) => {
    if (month.profit > 0 && (best === null || month.profit > months[best].profit)) best = index
  })
  return best
}

/**
 * Says how a finished month turned out, as a sentence.
 */
function ended(month: MonthTotals, money: (amount: number) => string): string {
  if (month.profit === 0) return `${monthName(month)} broke even.`
  return `${monthName(month)} ended ${money(Math.abs(month.profit))} ${month.profit > 0 ? 'ahead' : 'behind'}.`
}

/**
 * Returns one sentence about how this month is going, picked from what is most worth knowing. `money` writes an
 * amount without sign or cents, as it reads in a sentence.
 */
export function insight(trend: MonthTotals[], money: (amount: number) => string): string {
  const month = trend[trend.length - 1]
  if (!month) return ''
  const earlier = trend.length > 1 ? trend[trend.length - 2] : undefined
  const name = monthName(month)

  if (!hasEntries(month)) {
    const nothing = `Nothing in the books for ${name} yet.`
    return earlier && hasEntries(earlier) ? `${nothing} ${ended(earlier, money)}` : nothing
  }
  const others = trend.slice(0, -1).filter((other) => other.year === month.year && hasEntries(other))
  if (month.profit > 0 && others.length > 0 && others.every((other) => other.profit < month.profit)) {
    return `${name} is your best month of ${month.year} so far, ${money(month.profit)} ahead.`
  }
  if (earlier && hasEntries(earlier) && month.profit > earlier.profit) {
    return `${name} is running ${money(month.profit - earlier.profit)} better than ${monthName(earlier)}.`
  }
  if (month.profit < 0) return `${name} has cost ${money(-month.profit)} more than it brought in so far.`
  const ahead = month.profit === 0 ? `${name} is breaking even so far.` : `${name} is ${money(month.profit)} ahead so far.`
  return earlier && hasEntries(earlier) ? `${ahead} ${ended(earlier, money)}` : ahead
}
