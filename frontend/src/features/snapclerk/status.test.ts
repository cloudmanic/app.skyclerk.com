//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { explanationOf, hasEntry, hasPlace, labelNames, receiptMeta, receiptMoment, receiptState, receiptTitle, sentDay, stampOf } from './status'

const NOW = new Date(2026, 11, 29, 15, 0)

/** Writes a local time the way the server writes a moment. */
function at(year: number, month: number, day: number, hour = 11, minute = 30): string {
  return new Date(year, month - 1, day, hour, minute).toISOString()
}

describe('receiptState', () => {
  it('reads the three words the server sends', () => {
    expect(receiptState('Pending')).toBe('pending')
    expect(receiptState('Processed')).toBe('processed')
    expect(receiptState('Rejected')).toBe('rejected')
  })

  it('does not care about case or spaces', () => {
    expect(receiptState(' processed ')).toBe('processed')
    expect(receiptState('REJECTED')).toBe('rejected')
  })

  it('counts anything else as still being read', () => {
    expect(receiptState('')).toBe('pending')
    expect(receiptState('Error')).toBe('pending')
    expect(receiptState(null)).toBe('pending')
    expect(receiptState(undefined)).toBe('pending')
  })
})

describe('stampOf', () => {
  it('gives each state its mark, its word and its ink', () => {
    expect(stampOf('pending')).toMatchObject({ word: 'Pending', tone: 'blue', sign: 'wait' })
    expect(stampOf('processed')).toMatchObject({ word: 'Processed', tone: 'green', sign: 'tick' })
    expect(stampOf('rejected')).toMatchObject({ word: 'Rejected', tone: 'red', sign: 'cross' })
  })

  it('colours the tick green and the cross red', () => {
    expect(stampOf('processed').signColor).toBe('var(--money-in)')
    expect(stampOf('rejected').signColor).toBe('var(--money-out)')
  })
})

describe('explanationOf', () => {
  it('says what happens next for each state', () => {
    expect(explanationOf('pending')).toMatch(/reading this one/)
    expect(explanationOf('processed')).toMatch(/Filed in your ledger/)
    expect(explanationOf('rejected')).toMatch(/snap it again/)
  })
})

describe('receiptTitle', () => {
  it('names who was paid once the receipt is filed', () => {
    expect(receiptTitle({ status: 'Processed', contact: 'Office Depot' })).toBe('Office Depot')
  })

  it('falls back to a plain word when a filed receipt has no name', () => {
    expect(receiptTitle({ status: 'Processed', contact: '  ' })).toBe('Receipt')
  })

  it('says what is going on until then', () => {
    expect(receiptTitle({ status: 'Pending', contact: 'Shell' })).toBe('Being read')
    expect(receiptTitle({ status: 'Rejected', contact: '' })).toBe('Could not be filed')
  })
})

describe('sentDay', () => {
  it('says today for today', () => {
    expect(sentDay(at(2026, 12, 29, 8), NOW)).toBe('today')
  })

  it('leaves the year out for this year and adds it for another', () => {
    expect(sentDay(at(2026, 12, 15), NOW)).toBe('Dec 15')
    expect(sentDay(at(2025, 12, 15), NOW)).toBe('Dec 15, 2025')
  })

  it('is empty for text that is no date', () => {
    expect(sentDay('nonsense', NOW)).toBe('')
    expect(sentDay(null, NOW)).toBe('')
  })
})

describe('receiptMeta', () => {
  it('joins the day and the category of a filed receipt', () => {
    expect(receiptMeta({ status: 'Processed', contact: 'Office Depot', category: 'Office Supplies', created_at: at(2026, 12, 15) }, NOW)).toBe('Dec 15 · Office Supplies')
  })

  it('says Snapped for a receipt that is not filed', () => {
    expect(receiptMeta({ status: 'Pending', contact: '', category: 'Meals', created_at: at(2026, 12, 22) }, NOW)).toBe('Snapped Dec 22 · Meals')
    expect(receiptMeta({ status: 'Rejected', contact: '', category: '', created_at: at(2026, 12, 29, 9) }, NOW)).toBe('Snapped today')
    expect(receiptMeta({ status: 'Processed', contact: 'Shell', category: 'Fuel', created_at: at(2026, 12, 29, 9) }, NOW)).toBe('Today · Fuel')
  })

  it('names who was paid on a receipt that is not filed, when the sender said', () => {
    expect(receiptMeta({ status: 'Pending', contact: 'Shell', category: 'Fuel', created_at: at(2026, 12, 22) }, NOW)).toBe('Snapped Dec 22 · Shell · Fuel')
  })

  it('leaves out what is missing', () => {
    expect(receiptMeta({ status: 'Processed', contact: 'Shell', category: '', created_at: at(2026, 11, 10) }, NOW)).toBe('Nov 10')
    expect(receiptMeta({ status: 'Pending', contact: '', category: 'Meals', created_at: '' }, NOW)).toBe('Meals')
  })
})

describe('labelNames', () => {
  it('splits on commas and trims', () => {
    expect(labelNames('Business, Truck')).toEqual(['Business', 'Truck'])
    expect(labelNames('Truck,Q4')).toEqual(['Truck', 'Q4'])
  })

  it('drops blanks and repeats', () => {
    expect(labelNames(' , Travel,,Travel , ')).toEqual(['Travel'])
  })

  it('is empty for nothing', () => {
    expect(labelNames('')).toEqual([])
    expect(labelNames(null)).toEqual([])
    expect(labelNames(undefined)).toEqual([])
  })
})

describe('receiptMoment', () => {
  it('writes the day and the time', () => {
    expect(receiptMoment(at(2026, 12, 22, 11, 30), NOW)).toBe('Dec 22 at 11:30 AM')
  })

  it('adds the year for another year', () => {
    expect(receiptMoment(at(2025, 3, 4, 16, 5), NOW)).toBe('Mar 4, 2025 at 4:05 PM')
  })

  it('is nothing for the server’s "never"', () => {
    expect(receiptMoment('0001-01-01T00:00:00Z', NOW)).toBeNull()
    expect(receiptMoment(null, NOW)).toBeNull()
    expect(receiptMoment('', NOW)).toBeNull()
    expect(receiptMoment('not a date', NOW)).toBeNull()
  })
})

describe('hasEntry', () => {
  it('is true only for a filed receipt with an entry', () => {
    expect(hasEntry({ status: 'Processed', ledger_id: 501 })).toBe(true)
    expect(hasEntry({ status: 'Processed', ledger_id: 0 })).toBe(false)
    expect(hasEntry({ status: 'Pending', ledger_id: 501 })).toBe(false)
    expect(hasEntry({ status: 'Rejected', ledger_id: 0 })).toBe(false)
  })
})

describe('hasPlace', () => {
  it('needs both parts of the place', () => {
    expect(hasPlace({ lat: '45.52', lon: '-122.68' })).toBe(true)
    expect(hasPlace({ lat: '45.52', lon: '' })).toBe(false)
    expect(hasPlace({ lat: ' ', lon: ' ' })).toBe(false)
    expect(hasPlace({})).toBe(false)
  })
})
