//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it, vi } from 'vitest'
import { contactFixture, entryFixture, fileFixture, labelFixture } from '../../api/testing'
import type { LedgerEntry } from '../../api/types'
import type { Page } from '../../lib/api'
import { everyEntry, EXPORT_MAX_PAGES, exportFileName, ledgerRows } from './export'

/** One page of entries as the list call returns it. */
function pageOf(items: LedgerEntry[], lastPage: boolean): Page<LedgerEntry> {
  return { items, lastPage, total: 0, limit: 25, offset: 0 }
}

describe('ledgerRows', () => {
  it('writes only the header for no entries', () => {
    expect(ledgerRows([])).toEqual([['Date', 'Type', 'Contact', 'Person', 'Category', 'Labels', 'Amount', 'Note', 'Files']])
  })

  it('writes an expense with its sign, labels and file count', () => {
    const entry = entryFixture({ date: new Date(2026, 11, 14, 12).toISOString(), labels: [labelFixture({ id: 4, name: 'Shop' }), labelFixture({ id: 5, name: 'Tax, 2026' })], files: [fileFixture(), fileFixture({ id: 121 })] })
    expect(ledgerRows([entry])[1]).toEqual(['2026-12-14', 'Expense', 'Home Depot', '', 'Supplies', 'Shop, Tax, 2026', -84.12, 'Shelving for the shop', 2])
  })

  it('writes income, and the person behind a company', () => {
    const entry = entryFixture({ amount: 250, contact: contactFixture({ name: 'Acme', first_name: 'Jane', last_name: 'Doe' }), labels: [], files: [], note: '' })
    expect(ledgerRows([entry])[1].slice(1, 4)).toEqual(['Income', 'Acme', 'Jane Doe'])
  })

  it('names a contact without a company by the person, once', () => {
    const entry = entryFixture({ contact: contactFixture({ name: '', first_name: 'Jane', last_name: 'Doe' }) })
    expect(ledgerRows([entry])[1].slice(2, 4)).toEqual(['Jane Doe', ''])
  })
})

describe('everyEntry', () => {
  it('asks for page after page until the last one, with the same filters', async () => {
    const load = vi.fn().mockResolvedValueOnce(pageOf([entryFixture({ id: 1 }), entryFixture({ id: 2 })], false)).mockResolvedValueOnce(pageOf([entryFixture({ id: 3 })], true))
    const entries = await everyEntry({ type: 'expense', year: 2026 }, load)
    expect(entries.map((entry) => entry.id)).toEqual([1, 2, 3])
    expect(load.mock.calls.map(([params]) => params)).toEqual([
      { type: 'expense', year: 2026, page: 1 },
      { type: 'expense', year: 2026, page: 2 },
    ])
  })

  it('keeps an entry once when it shows up on two pages', async () => {
    const load = vi.fn().mockResolvedValueOnce(pageOf([entryFixture({ id: 1 }), entryFixture({ id: 2 })], false)).mockResolvedValueOnce(pageOf([entryFixture({ id: 2 }), entryFixture({ id: 3 })], true))
    expect((await everyEntry({}, load)).map((entry) => entry.id)).toEqual([1, 2, 3])
  })

  it('gives up the whole export when a page fails', async () => {
    const load = vi.fn().mockResolvedValueOnce(pageOf([entryFixture({ id: 1 })], false)).mockRejectedValueOnce(new Error('offline'))
    await expect(everyEntry({}, load)).rejects.toThrow('offline')
  })

  it('stops when the server never says it is done', async () => {
    const load = vi.fn().mockResolvedValue(pageOf([], false))
    expect(await everyEntry({}, load)).toEqual([])
    expect(load).toHaveBeenCalledTimes(EXPORT_MAX_PAGES)
  })
})

describe('exportFileName', () => {
  it('names the file after the day', () => {
    expect(exportFileName(new Date(2026, 11, 29))).toBe('skyclerk-ledger-2026-12-29.csv')
  })
})
