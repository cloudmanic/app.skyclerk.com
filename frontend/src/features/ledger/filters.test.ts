//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { apiFilters, choiceCount, clearChoices, isFiltered, NO_FILTER, rangeText, readFilter, sameFilter, switchType, toggleLabel, writeFilter, type LedgerFilter } from './filters'

/** Reads a filter from an address written as text. */
function read(query: string): LedgerFilter {
  return readFilter(new URLSearchParams(query))
}

const FULL: LedgerFilter = { type: 'expense', search: 'Home Depot', categoryId: 9, labelIds: [4, 12], year: 2026, from: '2026-01-01', to: '2026-03-31' }

describe('readFilter', () => {
  it('reads nothing from an empty address', () => {
    expect(read('')).toEqual(NO_FILTER)
  })

  it('reads every part of a full address', () => {
    expect(read('type=expense&search=Home+Depot&category=9&labels=4,12&year=2026&from=2026-01-01&to=2026-03-31')).toEqual(FULL)
  })

  it('drops a type it does not know', () => {
    expect(read('type=both').type).toBeNull()
    expect(read('type=INCOME').type).toBeNull()
    expect(read('type=income').type).toBe('income')
  })

  it('trims the search and keeps its special characters', () => {
    expect(read('search=%20%20B%26B%20%23%201%20').search).toBe('B&B # 1')
  })

  it('drops ids that are not whole numbers above zero', () => {
    expect(read('category=abc').categoryId).toBeNull()
    expect(read('category=0').categoryId).toBeNull()
    expect(read('category=-3').categoryId).toBeNull()
    expect(read('category=1.5').categoryId).toBeNull()
    expect(read('category=12').categoryId).toBe(12)
  })

  it('reads each label once, in order, and skips what is not an id', () => {
    expect(read('labels=7,3,7,x,,0,3').labelIds).toEqual([3, 7])
    expect(read('labels=').labelIds).toEqual([])
  })

  it('drops a year that is not four sensible digits', () => {
    expect(read('year=26').year).toBeNull()
    expect(read('year=20266').year).toBeNull()
    expect(read('year=abcd').year).toBeNull()
    expect(read('year=1899').year).toBeNull()
    expect(read('year=2019').year).toBe(2019)
  })

  it('drops days that do not exist or are not written as a day', () => {
    expect(read('from=2026-02-31').from).toBeNull()
    expect(read('from=2026-13-01').from).toBeNull()
    expect(read('to=12/31/2026').to).toBeNull()
    expect(read('from=2024-02-29').from).toBe('2024-02-29')
  })

  it('turns a range that runs backwards around', () => {
    expect(read('from=2026-03-31&to=2026-01-01')).toMatchObject({ from: '2026-01-01', to: '2026-03-31' })
  })
})

describe('writeFilter', () => {
  it('writes nothing for an empty filter', () => {
    expect(writeFilter(NO_FILTER).toString()).toBe('')
  })

  it('writes every part and reads back the same filter', () => {
    const written = writeFilter(FULL)
    expect(written.toString()).toBe('type=expense&search=Home+Depot&category=9&labels=4%2C12&year=2026&from=2026-01-01&to=2026-03-31')
    expect(readFilter(written)).toEqual(FULL)
  })

  it('escapes a search that would break an address', () => {
    const written = writeFilter({ ...NO_FILTER, search: 'B&B #1 = 50%' })
    expect(written.toString()).not.toContain('B&B')
    expect(readFilter(new URLSearchParams(written.toString())).search).toBe('B&B #1 = 50%')
  })

  it('keeps what else is in the address and takes out what the filter no longer has', () => {
    const current = new URLSearchParams('add=income&type=income&year=2025&labels=3')
    expect(writeFilter({ ...NO_FILTER, type: 'expense' }, current).toString()).toBe('add=income&type=expense')
    expect(current.toString()).toBe('add=income&type=income&year=2025&labels=3')
  })

  it('cleans what it is given: labels once and in order, the range the right way round', () => {
    const written = writeFilter({ ...NO_FILTER, search: '  acme ', labelIds: [9, 2, 9], from: '2026-06-01', to: '2026-01-01' })
    expect(readFilter(written)).toEqual({ ...NO_FILTER, search: 'acme', labelIds: [2, 9], from: '2026-01-01', to: '2026-06-01' })
  })
})

describe('filter helpers', () => {
  it('tells two filters apart by what they ask for, not by how they are written', () => {
    expect(sameFilter({ ...NO_FILTER, labelIds: [3, 7] }, { ...NO_FILTER, labelIds: [7, 3] })).toBe(true)
    expect(sameFilter({ ...NO_FILTER, search: 'a ' }, { ...NO_FILTER, search: 'a' })).toBe(true)
    expect(sameFilter(NO_FILTER, { ...NO_FILTER, year: 2026 })).toBe(false)
  })

  it('counts the choices of the filter sheet and leaves the type and the search out', () => {
    expect(choiceCount(NO_FILTER)).toBe(0)
    expect(choiceCount({ ...NO_FILTER, type: 'income', search: 'x' })).toBe(0)
    expect(choiceCount(FULL)).toBe(5)
    expect(choiceCount({ ...NO_FILTER, to: '2026-03-31' })).toBe(1)
  })

  it('knows when the ledger is narrowed at all', () => {
    expect(isFiltered(NO_FILTER)).toBe(false)
    expect(isFiltered({ ...NO_FILTER, search: '   ' })).toBe(false)
    expect(isFiltered({ ...NO_FILTER, search: 'a' })).toBe(true)
    expect(isFiltered({ ...NO_FILTER, type: 'income' })).toBe(true)
    expect(isFiltered({ ...NO_FILTER, from: '2026-01-01' })).toBe(true)
  })

  it('drops the category only when the type goes straight from one kind to the other', () => {
    const picked = { ...NO_FILTER, categoryId: 9 }
    expect(switchType(picked, 'income')).toMatchObject({ type: 'income', categoryId: 9 })
    expect(switchType({ ...picked, type: 'income' }, 'expense')).toMatchObject({ type: 'expense', categoryId: null })
    expect(switchType({ ...picked, type: 'expense' }, null)).toMatchObject({ type: null, categoryId: 9 })
    expect(switchType({ ...picked, type: 'expense' }, 'expense')).toMatchObject({ type: 'expense', categoryId: 9 })
  })

  it('adds a label once and takes it out again', () => {
    const once = toggleLabel({ ...NO_FILTER, labelIds: [7] }, 3)
    expect(once.labelIds).toEqual([3, 7])
    expect(toggleLabel(once, 7).labelIds).toEqual([3])
  })

  it('clears the sheet choices and keeps the type and the search', () => {
    expect(clearChoices(FULL)).toEqual({ ...NO_FILTER, type: 'expense', search: 'Home Depot' })
  })

  it('hands the filter to the server calls in their own words', () => {
    expect(apiFilters(NO_FILTER)).toEqual({ type: 'all', search: '', categoryId: null, labelIds: [], year: null, startDate: null, endDate: null })
    expect(apiFilters(FULL)).toEqual({ type: 'expense', search: 'Home Depot', categoryId: 9, labelIds: [4, 12], year: 2026, startDate: '2026-01-01', endDate: '2026-03-31' })
  })

  it('writes a range of days in words', () => {
    expect(rangeText({ from: null, to: null })).toBeNull()
    expect(rangeText({ from: '2026-01-01', to: '2026-03-31' })).toBe('Jan 1 – Mar 31, 2026')
    expect(rangeText({ from: '2025-12-01', to: '2026-01-15' })).toBe('Dec 1, 2025 – Jan 15, 2026')
    expect(rangeText({ from: '2026-01-01', to: null })).toBe('From Jan 1, 2026')
    expect(rangeText({ from: null, to: '2026-03-31' })).toBe('Until Mar 31, 2026')
  })
})
