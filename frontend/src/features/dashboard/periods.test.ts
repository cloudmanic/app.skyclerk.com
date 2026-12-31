//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PnlPeriod } from '../../api/types'
import {
  bestMonth,
  buildBooks,
  dashboardRange,
  everyMonth,
  hasEntries,
  headline,
  insight,
  lead,
  monthAndYear,
  monthKey,
  monthLetter,
  monthName,
  parseSpan,
  roundCents,
  spanTotals,
  spanWords,
  sumMonths,
  yearRange,
  type MonthTotals,
} from './periods'

/** Puts the clock back where the test run started, so one test's time zone never leaks into the next. */
afterEach(() => {
  vi.unstubAllEnvs()
})

/** Writes a whole amount as dollars, the way the screens pass a formatter in. */
const money = (amount: number) => `$${Math.round(amount).toLocaleString('en-US')}`

/** Builds a month by hand. */
function month(key: string, income = 0, expense = 0): MonthTotals {
  return { key, year: Number(key.slice(0, 4)), month: Number(key.slice(5)), income, expense, profit: roundCents(income - expense) }
}

/** Builds a row as the server sends it, with the expense below zero. */
function row(date: string, income: number, expense: number): PnlPeriod {
  return { date, income, expense: -expense, profit: income - expense }
}

describe('roundCents', () => {
  it('rounds the sums the server sends', () => {
    expect(roundCents(1200.1000000000001)).toBe(1200.1)
    expect(roundCents(-0.004)).toBe(0)
    expect(Object.is(roundCents(-0.004), 0)).toBe(true)
    expect(roundCents(2.006)).toBe(2.01)
    expect(roundCents(Number.NaN)).toBe(0)
  })
})

describe('parseSpan', () => {
  it('reads the three stretches and opens on the year', () => {
    expect(parseSpan('month')).toBe('month')
    expect(parseSpan('quarter')).toBe('quarter')
    expect(parseSpan('year')).toBe('year')
    expect(parseSpan('decade')).toBe('year')
    expect(parseSpan(null)).toBe('year')
  })
})

describe('monthKey', () => {
  it('names a month the way the server does', () => {
    expect(monthKey(2026, 11)).toBe('2026-12')
    expect(monthKey(2026, 0)).toBe('2026-01')
  })

  it('rolls over the ends of a year', () => {
    expect(monthKey(2026, -1)).toBe('2025-12')
    expect(monthKey(2026, 12)).toBe('2027-01')
    expect(monthKey(2026, -12)).toBe('2025-01')
  })
})

describe('dashboardRange and yearRange', () => {
  it('asks for twelve months back and on to the end of the year', () => {
    expect(dashboardRange(new Date(2026, 11, 29))).toEqual({ start: '2025-12-01', end: '2026-12-31' })
    expect(dashboardRange(new Date(2026, 5, 15))).toEqual({ start: '2025-06-01', end: '2026-12-31' })
  })

  it('reaches into the year before last from January', () => {
    expect(dashboardRange(new Date(2027, 0, 1))).toEqual({ start: '2026-01-01', end: '2027-12-31' })
  })

  it('does not skip a month from the last day of a long one', () => {
    // Twelve months before March 31 must be March, not "February 31" rolled into March of the wrong year.
    expect(dashboardRange(new Date(2028, 2, 31))).toEqual({ start: '2027-03-01', end: '2028-12-31' })
    expect(dashboardRange(new Date(2028, 1, 29))).toEqual({ start: '2027-02-01', end: '2028-12-31' })
  })

  it('covers the whole year', () => {
    expect(yearRange(new Date(2028, 1, 29))).toEqual({ start: '2028-01-01', end: '2028-12-31' })
  })

  it.each(['Pacific/Auckland', 'America/Los_Angeles', 'Asia/Kolkata', 'UTC'])('goes by the calendar on the wall in %s', (zone) => {
    vi.stubEnv('TZ', zone)
    expect(dashboardRange(new Date(2026, 11, 31, 23, 59))).toEqual({ start: '2025-12-01', end: '2026-12-31' })
    expect(dashboardRange(new Date(2027, 0, 1, 0, 0))).toEqual({ start: '2026-01-01', end: '2027-12-31' })
    expect(yearRange(new Date(2027, 0, 1, 0, 0))).toEqual({ start: '2027-01-01', end: '2027-12-31' })
  })
})

describe('everyMonth', () => {
  it('fills the months the server left out with zeros', () => {
    const months = everyMonth('2026-08', '2026-12', [row('2026-08', 3000, 1799.5), row('2026-10', 0, 50)])
    expect(months.map((item) => item.key)).toEqual(['2026-08', '2026-09', '2026-10', '2026-11', '2026-12'])
    expect(months[0]).toEqual({ key: '2026-08', year: 2026, month: 8, income: 3000, expense: 1799.5, profit: 1200.5 })
    expect(months[1]).toEqual({ key: '2026-09', year: 2026, month: 9, income: 0, expense: 0, profit: 0 })
    expect(months[2]).toMatchObject({ income: 0, expense: 50, profit: -50 })
  })

  it('crosses the end of a year', () => {
    expect(everyMonth('2025-11', '2026-02', []).map((item) => item.key)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02'])
  })

  it('gives every month when there is no data at all', () => {
    const months = everyMonth('2026-01', '2026-12', [])
    expect(months).toHaveLength(12)
    expect(months.every((item) => !hasEntries(item))).toBe(true)
  })

  it('rounds what the server added up', () => {
    const [only] = everyMonth('2026-01', '2026-01', [{ date: '2026-01', income: 1200.1000000000001, expense: -0.30000000000000004, profit: 1199.8000000000002 }])
    expect(only).toMatchObject({ income: 1200.1, expense: 0.3, profit: 1199.8 })
  })

  it('ignores rows outside the months asked for, quarters and years', () => {
    const months = everyMonth('2026-01', '2026-02', [row('2025-12', 5, 0), row('2026-Q1', 7, 0), row('2026', 9, 0), row('2026-02', 1, 0)])
    expect(months.map((item) => item.income)).toEqual([0, 1])
  })

  it('keeps the first of two rows for one month', () => {
    expect(everyMonth('2026-01', '2026-01', [row('2026-01', 1, 0), row('2026-01', 2, 0)])[0].income).toBe(1)
  })

  it('is empty when the last month comes before the first, or a month is no month', () => {
    expect(everyMonth('2026-05', '2026-04', [])).toEqual([])
    expect(everyMonth('soon', '2026-04', [])).toEqual([])
    expect(everyMonth('2026-01', 'later', [])).toEqual([])
  })
})

describe('buildBooks', () => {
  const today = new Date(2026, 11, 29)

  it('keeps thirteen months of trend ending with this month', () => {
    const books = buildBooks([row('2026-12', 3338.95, 2181.58)], [], today)
    expect(books.year).toBe(2026)
    expect(books.trend).toHaveLength(13)
    expect(books.trend[0].key).toBe('2025-12')
    expect(books.trend[12]).toMatchObject({ key: '2026-12', income: 3338.95, expense: 2181.58, profit: 1157.37 })
    expect(books.months).toHaveLength(13)
  })

  it('keeps the rest of the year out of the trend but in the months', () => {
    const books = buildBooks([row('2026-06', 100, 0), row('2026-11', 50, 0)], [], new Date(2026, 5, 15))
    expect(books.trend[books.trend.length - 1].key).toBe('2026-06')
    expect(books.trend[0].key).toBe('2025-06')
    expect(books.months[books.months.length - 1].key).toBe('2026-12')
    expect(books.months).toHaveLength(19)
  })

  it('lists the five largest expense categories, largest first, as amounts above zero', () => {
    const books = buildBooks(
      [],
      [
        { name: 'Sales', amount: 8075.5 },
        { name: 'Rent', amount: -2400 },
        { name: 'Meals', amount: -486.35 },
        { name: 'Contract Labor', amount: -4800 },
        { name: 'Software', amount: -1243.7 },
        { name: 'Travel Costs', amount: -1012.6 },
        { name: 'Advertising', amount: -320 },
        { name: 'Refunded', amount: 0 },
      ],
      today,
    )
    expect(books.topExpenses).toEqual([
      { name: 'Contract Labor', amount: 4800 },
      { name: 'Rent', amount: 2400 },
      { name: 'Software', amount: 1243.7 },
      { name: 'Travel Costs', amount: 1012.6 },
      { name: 'Meals', amount: 486.35 },
    ])
  })

  it('orders equal expenses by name', () => {
    const books = buildBooks([], [{ name: 'Zebra', amount: -10 }, { name: 'Apple', amount: -10 }], today)
    expect(books.topExpenses.map((item) => item.name)).toEqual(['Apple', 'Zebra'])
  })

  it('has zeros and no categories for an account with nothing in it', () => {
    const books = buildBooks([], [], today)
    expect(books.topExpenses).toEqual([])
    expect(spanTotals(books, 'year')).toEqual({ income: 0, expense: 0, profit: 0 })
    expect(bestMonth(books.trend)).toBeNull()
  })

  it('starts a new year with only January in it', () => {
    const books = buildBooks([row('2026-12', 900, 100), row('2027-01', 10, 4)], [], new Date(2027, 0, 1))
    expect(books.year).toBe(2027)
    expect(books.trend[0].key).toBe('2026-01')
    expect(books.trend[12].key).toBe('2027-01')
    expect(spanTotals(books, 'year')).toEqual({ income: 10, expense: 4, profit: 6 })
  })
})

describe('spanTotals', () => {
  const rows = [row('2025-12', 1000, 0), row('2026-09', 500, 100), row('2026-10', 300, 50), row('2026-11', 200, 250), row('2026-12', 100, 20)]

  it('adds up the month, the quarter and the year', () => {
    const books = buildBooks(rows, [], new Date(2026, 11, 29))
    expect(spanTotals(books, 'month')).toEqual({ income: 100, expense: 20, profit: 80 })
    expect(spanTotals(books, 'quarter')).toEqual({ income: 600, expense: 320, profit: 280 })
    expect(spanTotals(books, 'year')).toEqual({ income: 1100, expense: 420, profit: 680 })
  })

  it('leaves last year’s December out of this year', () => {
    const books = buildBooks(rows, [], new Date(2026, 11, 29))
    expect(spanTotals(books, 'year').income).toBe(1100)
  })

  it('counts the whole quarter and year, with months still to come', () => {
    const books = buildBooks([row('2026-04', 10, 0), row('2026-05', 20, 0), row('2026-06', 40, 0), row('2026-12', 80, 0)], [], new Date(2026, 3, 10))
    expect(spanTotals(books, 'month').income).toBe(10)
    expect(spanTotals(books, 'quarter').income).toBe(70)
    expect(spanTotals(books, 'year').income).toBe(150)
  })

  it('keeps the first quarter inside its own year', () => {
    const books = buildBooks([row('2026-12', 999, 0), row('2027-01', 5, 0), row('2027-02', 6, 0)], [], new Date(2027, 1, 14))
    expect(spanTotals(books, 'quarter').income).toBe(11)
  })

  it('is all zeros without months', () => {
    expect(spanTotals({ year: 2026, months: [], trend: [], topExpenses: [] }, 'year')).toEqual({ income: 0, expense: 0, profit: 0 })
  })

  it('adds cents without drift', () => {
    expect(sumMonths([month('2026-01', 0.1, 0), month('2026-02', 0.2, 0)])).toEqual({ income: 0.3, expense: 0, profit: 0.3 })
  })
})

describe('the headline', () => {
  it('starts by how the stretch went', () => {
    expect(lead(1)).toBe('You made')
    expect(lead(-1)).toBe('You lost')
    expect(lead(0)).toBe('You broke even')
  })

  it('ends with the stretch', () => {
    expect(spanWords('month')).toBe('this month.')
    expect(spanWords('quarter')).toBe('this quarter.')
    expect(spanWords('year')).toBe('this year.')
  })

  it('reads as one sentence', () => {
    const exact = (amount: number) => `$${amount.toFixed(2)}`
    expect(headline(2176.12, 'year', exact)).toBe('You made $2176.12 this year.')
    expect(headline(-50, 'month', exact)).toBe('You lost $50.00 this month.')
    expect(headline(0, 'quarter', exact)).toBe('You broke even this quarter.')
  })
})

describe('month names', () => {
  it('names a month in three ways', () => {
    const december = month('2026-12')
    expect(monthName(december)).toBe('December')
    expect(monthLetter(december)).toBe('D')
    expect(monthAndYear(december)).toBe('December 2026')
    expect(monthName(month('2026-01'))).toBe('January')
  })

  it('is empty for a month that is none', () => {
    expect(monthName({ ...month('2026-01'), month: 13 })).toBe('')
  })
})

describe('bestMonth', () => {
  it('finds the month with the highest gain', () => {
    expect(bestMonth([month('2026-01', 10, 20), month('2026-02', 50, 10), month('2026-03', 30, 0)])).toBe(1)
  })

  it('takes the first of two equal months', () => {
    expect(bestMonth([month('2026-01', 40, 0), month('2026-02', 40, 0)])).toBe(0)
  })

  it('finds none when no month gained', () => {
    expect(bestMonth([month('2026-01', 0, 20), month('2026-02')])).toBeNull()
    expect(bestMonth([])).toBeNull()
  })
})

describe('insight', () => {
  it('says nothing without months', () => {
    expect(insight([], money)).toBe('')
  })

  it('names the best month of the year so far', () => {
    expect(insight([month('2026-10', 500, 100), month('2026-11', 900, 100), month('2026-12', 3338.95, 2181.58)], money)).toBe(
      'December is your best month of 2026 so far, $1,157 ahead.',
    )
  })

  it('does not call the first month with entries the best', () => {
    expect(insight([month('2026-11'), month('2026-12', 500, 100)], money)).toBe('December is $400 ahead so far.')
  })

  it('does not count last year when it looks for the best month', () => {
    expect(insight([month('2026-12', 9000, 0), month('2027-01', 100, 0)], money)).toBe('January is $100 ahead so far. December ended $9,000 ahead.')
  })

  it('compares with the month before when this one is better but not the best', () => {
    expect(insight([month('2026-10', 5000, 0), month('2026-11', 100, 0), month('2026-12', 350, 0)], money)).toBe('December is running $250 better than November.')
    expect(insight([month('2026-10', 5000, 0), month('2026-11', 0, 300), month('2026-12', 0, 100)], money)).toBe('December is running $200 better than November.')
  })

  it('says what a losing month has cost', () => {
    expect(insight([month('2026-11', 500, 0), month('2026-12', 100, 350)], money)).toBe('December has cost $250 more than it brought in so far.')
  })

  it('says how far ahead the month is and how the one before ended', () => {
    expect(insight([month('2026-11', 900, 0), month('2026-12', 400, 0)], money)).toBe('December is $400 ahead so far. November ended $900 ahead.')
    expect(insight([month('2026-11', 100, 100), month('2026-12', 50, 50)], money)).toBe('December is breaking even so far. November broke even.')
  })

  it('says so when nothing is booked yet this month', () => {
    expect(insight([month('2026-11'), month('2026-12')], money)).toBe('Nothing in the books for December yet.')
    expect(insight([month('2026-11', 0, 75), month('2026-12')], money)).toBe('Nothing in the books for December yet. November ended $75 behind.')
    expect(insight([month('2026-12')], money)).toBe('Nothing in the books for December yet.')
  })
})
