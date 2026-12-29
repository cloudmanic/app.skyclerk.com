//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { Contact, LedgerEntry } from '../../api/types'
import { formatDayShort, parseDay } from '../../lib/dates'
import { fullName, plural } from '../../lib/text'

/** The ledger's rows of one month. */
export interface LedgerMonth {
  /** "2026-12", the same for the same month on every load. */
  id: string
  /** "December". */
  name: string
  /** "2026". */
  year: string
  /** True for the month it is now. */
  current: boolean
  entries: LedgerEntry[]
  /** Income minus expenses, or null while some of the month's rows are not loaded. */
  net: number | null
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/**
 * Returns the person behind a company, or nothing when the contact is only a company or only a person.
 */
export function contactPerson(contact: Pick<Contact, 'name' | 'first_name' | 'last_name'> | null | undefined): string {
  if (!contact || !contact.name?.trim()) return ''
  return fullName(contact.first_name, contact.last_name)
}

/**
 * Returns the day of an entry on the user's own calendar. An entry with a date that cannot be read is
 * filed under the first day there is, so it still shows and can be fixed.
 */
export function entryDay(entry: Pick<LedgerEntry, 'date'>): Date {
  return parseDay(entry.date) ?? new Date(1970, 0, 1)
}

/**
 * Adds amounts up in whole cents, because adding them as they are leaves crumbs such as 0.30000000000000004.
 */
export function sumAmounts(amounts: number[]): number {
  return amounts.reduce((sum, amount) => sum + Math.round(amount * 100), 0) / 100
}

/**
 * Splits rows, which come newest first, into months. `complete` says whether every matching row is loaded;
 * if not, more of the last month may follow, so it gets no sum.
 */
export function groupByMonth(entries: LedgerEntry[], complete: boolean, now: Date = new Date()): LedgerMonth[] {
  const months = new Map<string, LedgerMonth>()
  for (const entry of entries) {
    const day = entryDay(entry)
    const id = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}`
    let month = months.get(id)
    if (!month) {
      month = {
        id,
        name: MONTHS[day.getMonth()],
        year: String(day.getFullYear()),
        current: day.getFullYear() === now.getFullYear() && day.getMonth() === now.getMonth(),
        entries: [],
        net: null,
      }
      months.set(id, month)
    }
    month.entries.push(entry)
  }
  const list = [...months.values()]
  list.forEach((month, index) => {
    if (complete || index < list.length - 1) month.net = sumAmounts(month.entries.map((entry) => entry.amount))
  })
  return list
}

/**
 * "earned on Tue, Dec 22", the line under an entry's amount. Another year than this one is named.
 */
export function entrySentence(entry: Pick<LedgerEntry, 'date' | 'amount'>, now: Date = new Date()): string {
  const day = entryDay(entry)
  const text = day.getFullYear() === now.getFullYear() ? formatDayShort(day) : day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
  return `${entry.amount < 0 ? 'spent on' : 'earned on'} ${text}`
}

/**
 * "1 entry", "1,204 entries".
 */
export function entryCount(count: number): string {
  return plural(count, 'entry', 'entries')
}
