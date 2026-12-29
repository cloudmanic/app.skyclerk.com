//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { entryFixture } from '../../api/testing'
import type { LedgerEntry } from '../../api/types'
import { contactPerson, entryCount, entryDay, entrySentence, groupByMonth, sumAmounts } from './months'

const NOW = new Date(2026, 11, 29)

/** Builds an entry on a day at local noon, the way the app saves one. */
function entry(id: number, day: [number, number, number], amount: number): LedgerEntry {
  return entryFixture({ id, amount, date: new Date(day[0], day[1] - 1, day[2], 12).toISOString() })
}

describe('groupByMonth', () => {
  it('gives no months for no entries', () => {
    expect(groupByMonth([], true, NOW)).toEqual([])
  })

  it('splits entries into months, newest first, and marks the month it is now', () => {
    const months = groupByMonth([entry(1, [2026, 12, 23], 100), entry(2, [2026, 12, 1], -40), entry(3, [2026, 11, 30], -10), entry(4, [2025, 12, 31], 5)], true, NOW)
    expect(months.map((month) => [month.id, month.name, month.year, month.current, month.entries.map((item) => item.id)])).toEqual([
      ['2026-12', 'December', '2026', true, [1, 2]],
      ['2026-11', 'November', '2026', false, [3]],
      ['2025-12', 'December', '2025', false, [4]],
    ])
  })

  it('sums each month exactly, in cents', () => {
    const months = groupByMonth([entry(1, [2026, 12, 3], 0.1), entry(2, [2026, 12, 2], 0.2), entry(3, [2026, 12, 1], -0.3)], true, NOW)
    expect(months[0].net).toBe(0)
    expect(groupByMonth([entry(1, [2026, 12, 3], 0.1), entry(2, [2026, 12, 2], 0.2)], true, NOW)[0].net).toBe(0.3)
  })

  it('leaves the last month without a sum while more rows may follow', () => {
    const entries = [entry(1, [2026, 12, 23], 100), entry(2, [2026, 11, 30], -10)]
    expect(groupByMonth(entries, false, NOW).map((month) => month.net)).toEqual([100, null])
    expect(groupByMonth(entries, true, NOW).map((month) => month.net)).toEqual([100, -10])
  })

  it('keeps a month together even when its rows do not arrive side by side', () => {
    const months = groupByMonth([entry(1, [2026, 12, 23], 1), entry(2, [2026, 11, 30], 1), entry(3, [2026, 12, 2], 1)], true, NOW)
    expect(months.map((month) => month.entries.map((item) => item.id))).toEqual([[1, 3], [2]])
  })

  it('files an entry under the day on the reader\'s own calendar', () => {
    const lateOnNewYearsEve = entryFixture({ id: 9, date: new Date(2026, 11, 31, 23, 30).toISOString() })
    expect(groupByMonth([lateOnNewYearsEve], true, NOW)[0].id).toBe('2026-12')
  })

  it('still shows an entry whose date cannot be read', () => {
    const months = groupByMonth([entryFixture({ id: 5, date: 'not a date' })], true, NOW)
    expect(months).toHaveLength(1)
    expect(months[0].entries[0].id).toBe(5)
    expect(entryDay({ date: '' }).getFullYear()).toBe(1970)
  })
})

describe('words', () => {
  it('adds amounts up without leaving crumbs', () => {
    expect(sumAmounts([0.1, 0.2])).toBe(0.3)
    expect(sumAmounts([19.99, -19.99, 5])).toBe(5)
    expect(sumAmounts([])).toBe(0)
  })

  it('names the person behind a company, and nobody for a plain person', () => {
    expect(contactPerson({ name: 'Acme', first_name: 'Jane', last_name: 'Doe' })).toBe('Jane Doe')
    expect(contactPerson({ name: '', first_name: 'Jane', last_name: 'Doe' })).toBe('')
    expect(contactPerson({ name: 'Acme', first_name: '', last_name: '' })).toBe('')
    expect(contactPerson(null)).toBe('')
  })

  it('says earned for income and spent for an expense', () => {
    expect(entrySentence(entry(1, [2026, 12, 22], 85), NOW)).toBe('earned on Tue, Dec 22')
    expect(entrySentence(entry(1, [2026, 12, 7], -38.2), NOW)).toBe('spent on Mon, Dec 7')
  })

  it('names the year when it is not this one', () => {
    expect(entrySentence(entry(1, [2025, 12, 31], -1), NOW)).toBe('spent on Wed, Dec 31, 2025')
  })

  it('counts entries in words', () => {
    expect(entryCount(1)).toBe('1 entry')
    expect(entryCount(0)).toBe('0 entries')
    expect(entryCount(1204)).toBe('1,204 entries')
  })
})
