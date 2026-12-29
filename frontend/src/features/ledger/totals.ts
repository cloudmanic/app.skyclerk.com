//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { LedgerEntry } from '../../api/types'

/** What a set of entries comes to. `expense` is zero or below. */
export interface Totals {
  income: number
  expense: number
  profit: number
}

/**
 * Turns an amount into whole cents.
 */
function cents(amount: number): number {
  return Math.round((Number.isFinite(amount) ? amount : 0) * 100)
}

/**
 * Adds entries up in whole cents, so the result is exact.
 */
export function sumEntries(entries: Array<Pick<LedgerEntry, 'amount'>>): Totals {
  let income = 0
  let expense = 0
  for (const entry of entries) {
    const amount = cents(entry.amount)
    if (amount > 0) income += amount
    else expense += amount
  }
  return { income: income / 100, expense: expense / 100 || 0, profit: (income + expense) / 100 || 0 }
}

interface TotalsInput {
  /** What the server says the matching entries come to, once it has answered. */
  server: Totals | undefined
  /** The entries loaded so far. */
  entries: Array<Pick<LedgerEntry, 'amount'>>
  /** True when every matching entry is loaded. */
  complete: boolean
}

/**
 * Returns the totals for the top of the ledger, or nothing while they are not known. Entries that are all
 * on screen are added up here, which is exact and needs no second answer from the server; a longer list
 * takes the server's totals.
 */
export function ledgerTotals({ server, entries, complete }: TotalsInput): Totals | undefined {
  if (complete) return sumEntries(entries)
  return server
}
