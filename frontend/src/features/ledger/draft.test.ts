//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { ledgerBody } from '../../api/ledger'
import { contactFixture, entryFixture, fileFixture, labelFixture } from '../../api/testing'
import type { Category } from '../../api/types'
import { ApiError } from '../../lib/api'
import { toServerDate } from '../../lib/dates'
import { CURRENCIES } from '../more/currencies'
import { amountText, contactProblem, draftFromEntry, draftInput, draftProblems, firstProblem, hasChanges, newDraft, readProblems, withType, type EntryDraft } from './draft'

const SUPPLIES: Category = { id: 9, account_id: 1, name: 'Supplies', type: 'expense', count: 0 }
const SALES: Category = { id: 3, account_id: 1, name: 'Sales', type: 'income', count: 0 }

/** A form that is filled in and can be saved. */
function filled(overrides: Partial<EntryDraft> = {}): EntryDraft {
  return { type: 'expense', amountText: '84.12', contact: contactFixture(), category: SUPPLIES, day: '2026-12-14', labels: [labelFixture()], note: ' Shelving ', ...overrides }
}

describe('starting a form', () => {
  it('starts a new entry empty and dated today', () => {
    expect(newDraft('income', new Date(2026, 11, 29, 23, 50))).toEqual({ type: 'income', amountText: '', contact: null, category: null, day: '2026-12-29', labels: [], note: '' })
  })

  it('writes a stored amount without a sign, with the account\'s decimal mark', () => {
    expect(amountText(-84.12, 'en-US')).toBe('84.12')
    expect(amountText(1234.5, 'en-US')).toBe('1234.50')
    expect(amountText(-1234.5, 'de-DE')).toBe('1234,50')
    expect(amountText(0.1 + 0.2, 'en-US')).toBe('0.30')
  })

  it('saves an entry that was only opened with the same amount, in every currency on offer', () => {
    for (const { code, locale } of CURRENCIES) {
      const draft = { ...draftFromEntry(entryFixture({ amount: 12.5 }), locale), category: SALES }
      expect([code, Math.abs(draftInput(draft, { locale, files: [] }).amount)]).toEqual([code, 12.5])
    }
  })

  it('fills the form from an expense', () => {
    const entry = entryFixture({ date: new Date(2026, 11, 14, 12).toISOString() })
    expect(draftFromEntry(entry, 'en-US')).toEqual({ type: 'expense', amountText: '84.12', contact: entry.contact, category: entry.category, day: '2026-12-14', labels: entry.labels, note: 'Shelving for the shop' })
  })

  it('fills the form from income', () => {
    expect(draftFromEntry(entryFixture({ amount: 250, category: SALES }), 'en-US')).toMatchObject({ type: 'income', amountText: '250.00', category: SALES })
  })

  it('reads the day on the reader\'s own calendar', () => {
    expect(draftFromEntry(entryFixture({ date: new Date(2026, 0, 1, 0, 5).toISOString() }), 'en-US').day).toBe('2026-01-01')
  })
})

describe('withType', () => {
  it('keeps a category of the same kind', () => {
    expect(withType(filled(), 'expense').category).toBe(SUPPLIES)
  })

  it('drops a category of the other kind', () => {
    expect(withType(filled(), 'income')).toMatchObject({ type: 'income', category: null })
    expect(withType(filled({ type: 'income', category: SALES }), 'expense')).toMatchObject({ type: 'expense', category: null })
  })

  it('keeps everything else', () => {
    const before = filled()
    expect(withType(before, 'income')).toMatchObject({ amountText: before.amountText, contact: before.contact, labels: before.labels, note: before.note, day: before.day })
  })
})

describe('draftInput and the body it becomes', () => {
  it('sends an expense below zero with everything the server replaces', () => {
    const input = draftInput(filled(), { locale: 'en-US', files: [fileFixture({ id: 120 }), fileFixture({ id: 121 })] })
    expect(ledgerBody(input)).toEqual({
      date: toServerDate('2026-12-14'),
      amount: -84.12,
      note: 'Shelving',
      lat: 0,
      lon: 0,
      contact: { id: 51, name: 'Home Depot', first_name: '', last_name: '', email: '' },
      category: { id: 9, name: 'Supplies', type: '1' },
      labels: [{ id: 4, name: 'Shop' }],
      files: [{ id: 120 }, { id: 121 }],
    })
  })

  it('sends income above zero with the income kind', () => {
    const body = ledgerBody(draftInput(filled({ type: 'income', category: SALES, amountText: '1,250.50' }), { locale: 'en-US', files: [] }))
    expect(body.amount).toBe(1250.5)
    expect(body.category).toEqual({ id: 3, name: 'Sales', type: '2' })
    expect(body.files).toEqual([])
  })

  it('does not let a typed minus turn an expense into income', () => {
    expect(ledgerBody(draftInput(filled({ amountText: '-20' }), { locale: 'en-US', files: [] })).amount).toBe(-20)
    expect(ledgerBody(draftInput(filled({ type: 'income', category: SALES, amountText: '-20' }), { locale: 'en-US', files: [] })).amount).toBe(20)
  })

  it('reads the amount the way the account writes numbers', () => {
    expect(draftInput(filled({ amountText: '1.234' }), { locale: 'de-DE', files: [] }).amount).toBe(1234)
    expect(draftInput(filled({ amountText: '1.234' }), { locale: 'en-US', files: [] }).amount).toBe(1.234)
    expect(draftInput(filled({ amountText: '12,5' }), { locale: 'de-DE', files: [] }).amount).toBe(12.5)
  })

  it('carries the place and the maker of the entry being edited', () => {
    const entry = entryFixture({ id: 912, lat: 44.05, lon: -121.31, added_by_id: 7 })
    const body = ledgerBody(draftInput(filled(), { locale: 'en-US', files: [], entry }), entry.id)
    expect(body).toMatchObject({ id: 912, added_by_id: 7, lat: 44.05, lon: -121.31 })
  })
})

describe('checking the form', () => {
  it('finds nothing wrong with a filled form', () => {
    expect(draftProblems(draftInput(filled(), { locale: 'en-US', files: [] }))).toEqual({})
  })

  it('names every field that is missing', () => {
    const problems = draftProblems(draftInput({ ...newDraft('expense'), day: '' }, { locale: 'en-US', files: [] }))
    expect(problems).toEqual({ amount: 'Please enter an amount above zero.', contact: 'Please choose a contact.', category: 'Please choose a category.', date: 'Please choose a date.' })
  })

  it('refuses zero, words and nothing as an amount', () => {
    for (const text of ['0', '0.00', 'abc', '', '   ']) {
      expect(draftProblems(draftInput(filled({ amountText: text }), { locale: 'en-US', files: [] })).amount).toBe('Please enter an amount above zero.')
    }
  })

  it('points at the first field with a message, in the order of the form', () => {
    expect(firstProblem({ category: 'x', contact: 'y' })).toBe('contact')
    expect(firstProblem({ date: 'x', amount: 'y' })).toBe('amount')
    expect(firstProblem({})).toBeNull()
  })
})

describe('readProblems', () => {
  it('puts the server\'s field messages on their fields', () => {
    expect(readProblems(new ApiError(400, 'Bad', { amount: 'Too big.', category: 'Unknown category.' }))).toEqual({ fields: { amount: 'Too big.', category: 'Unknown category.' }, rest: null })
  })

  it('shows a message for a field the form does not have on its own', () => {
    expect(readProblems(new ApiError(400, 'Bad', { labels: 'A label is too long.', amount: 'Too big.' }))).toEqual({ fields: { amount: 'Too big.' }, rest: 'A label is too long.' })
  })

  it('shows a plain refusal on its own', () => {
    expect(readProblems(new ApiError(400, 'Ledger entry not found.'))).toEqual({ fields: {}, rest: 'Ledger entry not found.' })
  })

  it('gives anything else a message too', () => {
    expect(readProblems(new Error('boom')).rest).toBeTruthy()
    expect(readProblems(null).rest).toBeTruthy()
  })
})

describe('hasChanges', () => {
  const start = filled()

  it('sees no change in the form as it was opened', () => {
    expect(hasChanges(filled(), [120], start, [120])).toBe(false)
  })

  it('ignores the order of labels and files, and spaces around text', () => {
    const labels = [labelFixture({ id: 8, name: 'B' }), labelFixture({ id: 4, name: 'A' })]
    expect(hasChanges(filled({ labels: [...labels].reverse(), note: 'Shelving' }), [2, 1], filled({ labels }), [1, 2])).toBe(false)
  })

  it('sees each kind of change', () => {
    const changes: Array<Partial<EntryDraft>> = [{ type: 'income' }, { amountText: '84.13' }, { contact: contactFixture({ id: 52 }) }, { contact: null }, { category: SALES }, { day: '2026-12-15' }, { labels: [] }, { note: 'Other' }]
    for (const change of changes) expect(hasChanges(filled(change), [120], start, [120])).toBe(true)
  })

  it('sees a file that was added or taken off', () => {
    expect(hasChanges(start, [120, 121], start, [120])).toBe(true)
    expect(hasChanges(start, [], start, [120])).toBe(true)
  })
})

describe('contactProblem', () => {
  it('takes a company, or a first and a last name', () => {
    expect(contactProblem({ name: 'Acme', first_name: '', last_name: '', email: '' })).toBeNull()
    expect(contactProblem({ name: '', first_name: 'Jane', last_name: 'Doe', email: '' })).toBeNull()
  })

  it('refuses half a name and nothing at all', () => {
    expect(contactProblem({ name: '  ', first_name: 'Jane', last_name: ' ', email: 'j@example.com' })).toBe('Enter a company name, or a first and a last name.')
    expect(contactProblem({ name: '', first_name: '', last_name: '', email: '' })).toBeTruthy()
  })
})
