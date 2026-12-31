//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { contactName } from '../../api/contacts'
import { listLedger, type LedgerFilters } from '../../api/ledger'
import type { LedgerEntry } from '../../api/types'
import type { CsvCell } from '../../lib/csv'
import { toDayString } from '../../lib/dates'
import { fullName } from '../../lib/text'
import { entryDay } from './months'

/** The most pages an export asks for, so a wrong answer from the server cannot loop for ever. */
export const EXPORT_MAX_PAGES = 400

const HEADER = ['Date', 'Type', 'Contact', 'Person', 'Category', 'Labels', 'Amount', 'Note', 'Files']

/**
 * Writes entries as the rows of a spreadsheet, under a header row. Amounts keep their sign and stay plain
 * numbers, so a spreadsheet can add them up.
 */
export function ledgerRows(entries: LedgerEntry[]): CsvCell[][] {
  const rows = entries.map((entry) => [
    toDayString(entryDay(entry)),
    entry.amount < 0 ? 'Expense' : 'Income',
    contactName(entry.contact),
    entry.contact?.name?.trim() ? fullName(entry.contact.first_name, entry.contact.last_name) : '',
    entry.category?.name ?? '',
    entry.labels.map((label) => label.name).join(', '),
    entry.amount,
    entry.note,
    entry.files.length,
  ])
  return [HEADER, ...rows]
}

/**
 * Gets every entry the filters match, a page after the other, because the server only gives 25 at a time.
 */
export async function everyEntry(filters: LedgerFilters, loadPage: typeof listLedger = listLedger): Promise<LedgerEntry[]> {
  const entries: LedgerEntry[] = []
  const seen = new Set<number>()
  for (let page = 1; page <= EXPORT_MAX_PAGES; page++) {
    const result = await loadPage({ ...filters, page })
    for (const entry of result.items) {
      // A row can arrive twice when the ledger changes between two pages.
      if (seen.has(entry.id)) continue
      seen.add(entry.id)
      entries.push(entry)
    }
    if (result.lastPage) break
  }
  return entries
}

/**
 * Names the export's file after the day it was made.
 */
export function exportFileName(now: Date = new Date()): string {
  return `skyclerk-ledger-${toDayString(now)}.csv`
}
