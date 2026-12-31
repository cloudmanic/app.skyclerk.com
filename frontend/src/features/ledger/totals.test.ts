//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { ledgerTotals, sumEntries } from './totals'

describe('sumEntries', () => {
  it('is all zero for no entries', () => {
    expect(sumEntries([])).toEqual({ income: 0, expense: 0, profit: 0 })
  })

  it('keeps income and expenses apart and expenses below zero', () => {
    expect(sumEntries([{ amount: 100 }, { amount: -45 }, { amount: 20.5 }, { amount: -0.5 }])).toEqual({ income: 120.5, expense: -45.5, profit: 75 })
  })

  it('adds in whole cents, so nothing drifts', () => {
    const entries = Array.from({ length: 10 }, () => ({ amount: 0.1 }))
    expect(sumEntries(entries).income).toBe(1)
    expect(sumEntries([{ amount: 0.1 }, { amount: 0.2 }, { amount: -0.3 }])).toEqual({ income: 0.3, expense: -0.3, profit: 0 })
  })

  it('gives a loss as a profit below zero', () => {
    expect(sumEntries([{ amount: 10 }, { amount: -100 }])).toEqual({ income: 10, expense: -100, profit: -90 })
  })

  it('never writes zero as minus zero', () => {
    const totals = sumEntries([{ amount: 5 }])
    expect(Object.is(totals.expense, 0)).toBe(true)
    expect(Object.is(sumEntries([{ amount: -5 }, { amount: 5 }]).profit, 0)).toBe(true)
  })

  it('counts an amount that is not a number as nothing', () => {
    expect(sumEntries([{ amount: Number.NaN }, { amount: 3 }])).toEqual({ income: 3, expense: 0, profit: 3 })
  })
})

describe('ledgerTotals', () => {
  const server = { income: 5000, expense: -1200, profit: 3800 }

  it('adds up the entries itself when all of them are on screen', () => {
    expect(ledgerTotals({ server, entries: [{ amount: 10 }, { amount: -4 }], complete: true })).toEqual({ income: 10, expense: -4, profit: 6 })
  })

  it('does not wait for the server when the list is complete', () => {
    expect(ledgerTotals({ server: undefined, entries: [], complete: true })).toEqual({ income: 0, expense: 0, profit: 0 })
  })

  it('takes the server\'s totals when more entries match than are loaded', () => {
    expect(ledgerTotals({ server, entries: [{ amount: 10 }], complete: false })).toBe(server)
  })

  it('knows nothing until the server has answered for a long list', () => {
    expect(ledgerTotals({ server: undefined, entries: [{ amount: 10 }], complete: false })).toBeUndefined()
  })
})
