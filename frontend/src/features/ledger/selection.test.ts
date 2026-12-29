//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { entriesPhrase, hasAll, keepListed, selectedIds, toggleAll, toggleRow, type Selection } from './selection'

const ROWS = [{ id: 5 }, { id: 3 }, { id: 9 }]

describe('selection', () => {
  it('ticks a row and unticks it again without changing the set it was given', () => {
    const none: Selection = new Set()
    const one = toggleRow(none, 3)
    expect([...one]).toEqual([3])
    expect(none.size).toBe(0)
    expect(toggleRow(one, 3).size).toBe(0)
  })

  it('knows when every row on screen is ticked', () => {
    expect(hasAll(new Set([5, 3, 9]), ROWS)).toBe(true)
    expect(hasAll(new Set([5, 3]), ROWS)).toBe(false)
    expect(hasAll(new Set([5, 3, 9, 77]), ROWS)).toBe(true)
    expect(hasAll(new Set(), [])).toBe(false)
  })

  it('ticks all rows, and none when all are ticked', () => {
    expect([...toggleAll(new Set([3]), ROWS)]).toEqual([5, 3, 9])
    expect(toggleAll(new Set([5, 3, 9]), ROWS).size).toBe(0)
  })

  it('drops ticks of rows that are no longer listed', () => {
    expect([...keepListed(new Set([5, 77, 9]), ROWS)]).toEqual([5, 9])
  })

  it('returns the same set when every tick is still listed', () => {
    const selection: Selection = new Set([5, 9])
    expect(keepListed(selection, ROWS)).toBe(selection)
  })

  it('gives the ticked ids in the order of the list', () => {
    expect(selectedIds(new Set([9, 5, 77]), ROWS)).toEqual([5, 9])
  })

  it('counts entries in words', () => {
    expect(entriesPhrase(1)).toBe('1 ledger entry')
    expect(entriesPhrase(2)).toBe('2 ledger entries')
    expect(entriesPhrase(1500)).toBe('1,500 ledger entries')
  })
})
