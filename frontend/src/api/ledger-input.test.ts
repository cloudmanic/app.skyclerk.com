//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { ApiError } from '../lib/api'
import { ledgerBody, ledgerContact, ledgerInputFrom, type LedgerInput } from './ledger-input'
import { contactFixture, entryFixture, fileFixture, labelFixture } from './testing'

/** Noon on December 14, 2026 on this computer's clock, as the server takes it. */
const NOON = new Date(2026, 11, 14, 12).toISOString()

/** A filled-in expense form. */
function expenseInput(overrides: Partial<LedgerInput> = {}): LedgerInput {
  return {
    kind: 'expense',
    amount: 84.12,
    date: '2026-12-14',
    note: '  Shelving for the shop ',
    contact: contactFixture(),
    category: { id: 9, name: 'Supplies', type: 'expense' },
    labels: [labelFixture()],
    files: [fileFixture()],
    ...overrides,
  }
}

/** Runs a function that must throw and returns the `ApiError` it threw. */
function refusal(run: () => unknown): ApiError {
  try {
    run()
  } catch (error) {
    if (error instanceof ApiError) return error
    throw error
  }
  throw new Error('Nothing was thrown.')
}

describe('ledgerContact', () => {
  it('sends the four fields the server writes back onto the contact, and the id', () => {
    expect(ledgerContact(contactFixture({ name: ' Home Depot ', email: 'pro@homedepot.test' }))).toEqual({ id: 51, name: 'Home Depot', first_name: '', last_name: '', email: 'pro@homedepot.test' })
  })

  it('leaves the id out for a contact that is not stored yet', () => {
    expect(ledgerContact({ first_name: 'Sam', last_name: 'Ortiz' })).toEqual({ name: '', first_name: 'Sam', last_name: 'Ortiz', email: '' })
  })
})

describe('ledgerBody', () => {
  it('builds an expense exactly as the server takes it', () => {
    expect(ledgerBody(expenseInput())).toEqual({
      date: NOON,
      amount: -84.12,
      note: 'Shelving for the shop',
      lat: 0,
      lon: 0,
      contact: { id: 51, name: 'Home Depot', first_name: '', last_name: '', email: '' },
      category: { id: 9, name: 'Supplies', type: '1' },
      labels: [{ id: 4, name: 'Shop' }],
      files: [{ id: 120 }],
    })
  })

  it('builds income with an amount above zero and the income kind', () => {
    const body = ledgerBody(expenseInput({ kind: 'income', amount: 1500, category: { id: 21, name: 'Sales', type: 'income' } }))
    expect(body.amount).toBe(1500)
    expect(body.category).toEqual({ id: 21, name: 'Sales', type: '2' })
  })

  it('lets the kind alone decide the sign, whatever sign was typed', () => {
    expect(ledgerBody(expenseInput({ amount: -50 })).amount).toBe(-50)
    expect(ledgerBody(expenseInput({ kind: 'income', amount: -50 })).amount).toBe(50)
  })

  it('rounds the amount to cents', () => {
    expect(ledgerBody(expenseInput({ amount: 10.126 })).amount).toBe(-10.13)
  })

  it('sends the day as noon on the user\'s clock, from text or from a date', () => {
    expect(ledgerBody(expenseInput({ date: '2026-12-14' })).date).toBe(NOON)
    expect(ledgerBody(expenseInput({ date: new Date(2026, 11, 14, 23, 59) })).date).toBe(NOON)
    expect(ledgerBody(expenseInput({ date: '2026-12-14T08:00:00Z' })).date).toBe(NOON)
  })

  it.each([
    ['1', '1'],
    ['2', '2'],
    ['expense', '1'],
    ['income', '2'],
  ] as const)('writes the category kind %s as the number %s', (type, code) => {
    expect(ledgerBody(expenseInput({ category: { id: 9, name: 'Supplies', type } })).category.type).toBe(code)
  })

  it('uses the entry\'s kind for a category that has none', () => {
    expect(ledgerBody(expenseInput({ category: { name: 'Software' } })).category).toEqual({ name: 'Software', type: '1' })
    expect(ledgerBody(expenseInput({ kind: 'income', category: { name: ' Tips ' } })).category).toEqual({ name: 'Tips', type: '2' })
  })

  it('sends new labels by name alone and drops blank ones', () => {
    const body = ledgerBody(expenseInput({ labels: [{ id: 4, name: 'Shop' }, { name: ' Q4 ' }, { name: '  ' }] }))
    expect(body.labels).toEqual([{ id: 4, name: 'Shop' }, { name: 'Q4' }])
  })

  it('sends empty lists and zeros for what the form left out', () => {
    const body = ledgerBody(expenseInput({ labels: undefined, files: undefined, note: undefined }))
    expect(body).toMatchObject({ labels: [], files: [], note: '', lat: 0, lon: 0 })
  })

  it('keeps the place of an entry', () => {
    expect(ledgerBody(expenseInput({ lat: 45.52, lon: -122.68 }))).toMatchObject({ lat: 45.52, lon: -122.68 })
  })

  it('names the entry and its maker in the body of a save', () => {
    const body = ledgerBody(expenseInput({ addedById: 7 }), 912)
    expect(body.id).toBe(912)
    expect(body.added_by_id).toBe(7)
    expect(ledgerBody(expenseInput())).not.toHaveProperty('id')
    expect(ledgerBody(expenseInput())).not.toHaveProperty('added_by_id')
  })

  it('accepts a person with a first and a last name as the contact', () => {
    expect(ledgerBody(expenseInput({ contact: { first_name: 'Sam', last_name: 'Ortiz' } })).contact).toEqual({ name: '', first_name: 'Sam', last_name: 'Ortiz', email: '' })
  })

  it('refuses a form with nothing in it, with a message for each field', () => {
    const error = refusal(() => ledgerBody({ kind: 'expense', amount: 0, date: '', contact: {}, category: { name: ' ' } }))
    expect(error.status).toBe(400)
    expect(error.fields).toEqual({
      date: 'Please choose a date.',
      amount: 'Please enter an amount above zero.',
      contact: 'Please choose a contact.',
      category: 'Please choose a category.',
    })
    expect(error.message).toBe('Please choose a date.')
  })

  it.each([0, Number.NaN, Number.POSITIVE_INFINITY, 0.004])('refuses the amount %s', (amount) => {
    expect(refusal(() => ledgerBody(expenseInput({ amount }))).fields).toEqual({ amount: 'Please enter an amount above zero.' })
  })

  it.each(['', 'soon', '2026-02-30'])('refuses the date "%s"', (date) => {
    expect(refusal(() => ledgerBody(expenseInput({ date }))).fields).toEqual({ date: 'Please choose a date.' })
  })

  it('refuses a person with only one name', () => {
    expect(refusal(() => ledgerBody(expenseInput({ contact: { first_name: 'Sam' } }))).fields).toEqual({ contact: 'Please choose a contact.' })
  })
})

describe('ledgerInputFrom', () => {
  it('turns a stored expense into a form, carrying everything a save must send back', () => {
    const entry = entryFixture({ lat: 45.52, lon: -122.68 })
    expect(ledgerInputFrom(entry)).toEqual({
      kind: 'expense',
      amount: 84.12,
      date: '2026-12-14',
      note: 'Shelving for the shop',
      contact: entry.contact,
      category: entry.category,
      labels: entry.labels,
      files: entry.files,
      lat: 45.52,
      lon: -122.68,
      addedById: 7,
    })
  })

  it('reads income from an amount above zero', () => {
    expect(ledgerInputFrom(entryFixture({ amount: 250 }))).toMatchObject({ kind: 'income', amount: 250 })
  })

  it('reads the day on the user\'s own calendar', () => {
    const late = new Date(2026, 11, 14, 23, 30).toISOString()
    expect(ledgerInputFrom(entryFixture({ date: late })).date).toBe('2026-12-14')
  })

  it('makes a body that saves the entry unchanged', () => {
    const body = ledgerBody(ledgerInputFrom(entryFixture()), 912)
    expect(body).toEqual({
      id: 912,
      added_by_id: 7,
      date: new Date(2026, 11, 14, 12).toISOString(),
      amount: -84.12,
      note: 'Shelving for the shop',
      lat: 0,
      lon: 0,
      contact: { id: 51, name: 'Home Depot', first_name: '', last_name: '', email: '' },
      category: { id: 9, name: 'Supplies', type: '1' },
      labels: [{ id: 4, name: 'Shop' }],
      files: [{ id: 120 }],
    })
  })
})
