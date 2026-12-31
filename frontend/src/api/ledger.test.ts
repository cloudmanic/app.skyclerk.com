//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { track } from '../lib/analytics'
import { signInForTest } from '../test/render'
import { fail, failFields, json, mockServer, NO_CONTENT, page } from '../test/server'
import {
  createLedger,
  deleteLedger,
  deleteLedgers,
  getLedger,
  getLedgerPlSummary,
  getLedgerSummary,
  LEDGER_PAGE_SIZE,
  listLedger,
  updateLedger,
  useLedgerEntry,
  useLedgerInfinite,
  useLedgerList,
  useLedgerPlSummary,
  useLedgerSummary,
  type LedgerInput,
} from './ledger'
import { contactFixture, fileFixture, labelFixture, rawEntryFixture, renderApiHook } from './testing'

vi.mock('../lib/analytics', () => ({ identify: vi.fn(), resetAnalytics: vi.fn(), track: vi.fn() }))

/** Noon on December 14, 2026 on this computer's clock, as the server takes it. */
const NOON = new Date(2026, 11, 14, 12).toISOString()

/** A filled-in expense form with a stored contact. */
function expenseInput(overrides: Partial<LedgerInput> = {}): LedgerInput {
  return {
    kind: 'expense',
    amount: 84.12,
    date: '2026-12-14',
    note: 'Shelving for the shop',
    contact: contactFixture(),
    category: { id: 9, name: 'Supplies', type: 'expense' },
    labels: [labelFixture()],
    files: [fileFixture()],
    ...overrides,
  }
}

/** The body a save of `expenseInput()` must send. */
const EXPENSE_BODY = {
  date: NOON,
  amount: -84.12,
  note: 'Shelving for the shop',
  lat: 0,
  lon: 0,
  contact: { id: 51, name: 'Home Depot', first_name: '', last_name: '', email: '' },
  category: { id: 9, name: 'Supplies', type: '1' },
  labels: [{ id: 4, name: 'Shop' }],
  files: [{ id: 120 }],
}

beforeEach(() => {
  vi.mocked(track).mockClear()
  signInForTest()
})

describe('listLedger', () => {
  it('asks for page 1 with no filters by default', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger': page([rawEntryFixture()]) })
    await listLedger()
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].method).toBe('GET')
    expect(server.requests[0].query).toEqual({ page: '1' })
  })

  it('sends every filter the way the server reads it', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger': page([]) })
    await listLedger({ page: 3, type: 'expense', search: '  depot ', categoryId: 9, labelIds: [4, 9, 4, 0], order: 'LedgerId', sort: 'ASC' })
    expect(server.requests[0].query).toEqual({ page: '3', type: 'expense', search: 'depot', category_id: '9', label_ids: '4,9', order: 'LedgerId', sort: 'ASC' })
  })

  it('leaves out "all" and empty filters', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger': page([]) })
    await listLedger({ type: 'all', search: '   ', categoryId: null, labelIds: [], year: null, startDate: '', endDate: null })
    expect(server.requests[0].query).toEqual({ page: '1' })
  })

  it('asks for a year as its first day to the day after its last, so December 31 is not lost', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger': page([]) })
    await listLedger({ year: 2026 })
    expect(server.requests[0].query).toEqual({ page: '1', start_date: '2026-01-01', end_date: '2027-01-01' })
  })

  it('asks for the day after the last day of a range, so that day is included', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger': page([]) })
    await listLedger({ startDate: '2026-02-01', endDate: '2026-02-28' })
    expect(server.requests[0].query).toEqual({ page: '1', start_date: '2026-02-01', end_date: '2026-03-01' })
  })

  it('keeps a range inside the year when both are given', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger': page([]) })
    await listLedger({ year: 2026, startDate: '2025-06-01', endDate: '2026-03-31' })
    expect(server.requests[0].query).toEqual({ page: '1', start_date: '2026-01-01', end_date: '2026-04-01' })
  })

  it('ignores a date that is no day', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger': page([]) })
    await listLedger({ startDate: 'soon', endDate: '2026-02-30' })
    expect(server.requests[0].query).toEqual({ page: '1' })
  })

  it('returns the entries with the category kind as a word, and the paging', async () => {
    mockServer({ 'GET /api/v3/1/ledger': page([rawEntryFixture(), rawEntryFixture({ id: 913, amount: 20, category: { id: 21, name: 'Sales', type: '2' }, labels: null, files: null })], { lastPage: false, total: 60, limit: 25, offset: 0 }) })
    const result = await listLedger()
    expect(result.items.map((entry) => entry.category.type)).toEqual(['expense', 'income'])
    expect(result.items[1].labels).toEqual([])
    expect(result.items[1].files).toEqual([])
    expect(result).toMatchObject({ lastPage: false, total: 60, limit: LEDGER_PAGE_SIZE, offset: 0 })
  })

  it('ends an empty list, although the server says more pages follow', async () => {
    mockServer({ 'GET /api/v3/1/ledger': page([], { lastPage: false, total: 0 }) })
    expect(await listLedger()).toMatchObject({ items: [], lastPage: true, total: 0 })
  })

  it('reads an answer with no body, which a bad sort order gets, as an empty list', async () => {
    mockServer({ 'GET /api/v3/1/ledger': { status: 200 } })
    expect(await listLedger({ sort: 'ASC' })).toMatchObject({ items: [], lastPage: true })
  })

  it('finds nothing when the server ignored a search that matches no contact', async () => {
    mockServer({ 'GET /api/v3/1/ledger': page([rawEntryFixture()], { lastPage: false, total: 32 }) })
    expect(await listLedger({ search: 'zzz' })).toEqual({ items: [], lastPage: true, total: 0, limit: 25, offset: 0 })
  })

  it.each(['depot', 'HOME', 'h_me', 'ho%pot'])('keeps the rows of the search "%s", which the server did apply', async (search) => {
    mockServer({ 'GET /api/v3/1/ledger': page([rawEntryFixture()]) })
    expect((await listLedger({ search })).items).toHaveLength(1)
  })

  it('matches a search against a person\'s first or last name too', async () => {
    mockServer({ 'GET /api/v3/1/ledger': page([rawEntryFixture({ contact: contactFixture({ name: '', first_name: 'Sam', last_name: 'Ortiz (CPA)' }) })]) })
    expect((await listLedger({ search: 'sam' })).items).toHaveLength(1)
    expect((await listLedger({ search: 'ortiz (c' })).items).toHaveLength(1)
    expect((await listLedger({ search: 'depot' })).items).toHaveLength(0)
  })

  it('finds nothing when the server ignored a label filter no entry carries', async () => {
    mockServer({ 'GET /api/v3/1/ledger': page([rawEntryFixture(), rawEntryFixture({ id: 913, labels: [] })], { total: 32 }) })
    expect(await listLedger({ labelIds: [77] })).toMatchObject({ items: [], lastPage: true, total: 0 })
  })

  it('keeps the rows of a label filter the server did apply', async () => {
    mockServer({ 'GET /api/v3/1/ledger': page([rawEntryFixture()]) })
    expect((await listLedger({ labelIds: [77, 4] })).items).toHaveLength(1)
  })

  it('throws what the server said', async () => {
    mockServer({ 'GET /api/v3/1/ledger': fail('Error with category_id') })
    await expect(listLedger({ categoryId: 9 })).rejects.toMatchObject({ status: 400, message: 'Error with category_id' })
  })
})

describe('getLedger', () => {
  it('gets one entry, cleaned', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger/912': json(rawEntryFixture()) })
    const entry = await getLedger(912)
    expect(server.requests[0].query).toEqual({})
    expect(entry.id).toBe(912)
    expect(entry.category.type).toBe('expense')
    expect(entry.files[0].url).toBe('https://cdn.test/120_receipt.pdf?sig=1')
  })

  it('throws when the entry is not there, which the server answers with a 400', async () => {
    mockServer({ 'GET /api/v3/1/ledger/5': fail('Ledger entry not found.') })
    await expect(getLedger(5)).rejects.toMatchObject({ status: 400, message: 'Ledger entry not found.' })
  })
})

describe('createLedger', () => {
  it('posts the exact body for a stored contact and returns the stored entry', async () => {
    const server = mockServer({ 'POST /api/v3/1/ledger': { status: 201, body: rawEntryFixture({ contact: contactFixture({ avatar_url: '' }) }) } })
    const entry = await createLedger(expenseInput())
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].body).toEqual(EXPENSE_BODY)
    expect(server.requests[0].headers['Content-Type']).toBe('application/json')
    expect(entry.id).toBe(912)
    expect(entry.category.type).toBe('expense')
    // The answer to an add has no picture for the contact, so the one the form had is kept.
    expect(entry.contact.avatar_url).toBe('https://cdn.test/avatars/51.png?sig=1')
  })

  it('records an expense', async () => {
    mockServer({ 'POST /api/v3/1/ledger': { status: 201, body: rawEntryFixture() } })
    await createLedger(expenseInput())
    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenCalledWith('ledger-create', { ledgerEntryType: 'expense' })
  })

  it('records income', async () => {
    const server = mockServer({ 'POST /api/v3/1/ledger': { status: 201, body: rawEntryFixture({ amount: 250, category: { id: 21, name: 'Sales', type: '2' } }) } })
    await createLedger(expenseInput({ kind: 'income', amount: 250, category: { id: 21, name: 'Sales', type: 'income' } }))
    expect(server.requests[0].body).toMatchObject({ amount: 250, category: { id: 21, name: 'Sales', type: '2' } })
    expect(track).toHaveBeenCalledWith('ledger-create', { ledgerEntryType: 'income' })
  })

  it('adds a new contact first and files the entry under its id', async () => {
    const created = contactFixture({ id: 88, name: '', first_name: 'Sam', last_name: 'Ortiz', avatar_url: 'https://cdn.test/avatars/88.png' })
    const server = mockServer({
      'POST /api/v3/1/contacts': { status: 201, body: created },
      'POST /api/v3/1/ledger': { status: 201, body: rawEntryFixture({ contact: { ...created, avatar_url: '' } }) },
    })
    const entry = await createLedger(expenseInput({ contact: { first_name: 'Sam', last_name: 'Ortiz' } }))
    expect(server.requests.map((request) => `${request.method} ${request.path}`)).toEqual(['POST /api/v3/1/contacts', 'POST /api/v3/1/ledger'])
    expect(server.requests[0].body).toMatchObject({ name: '', first_name: 'Sam', last_name: 'Ortiz' })
    expect(server.requests[1].body).toMatchObject({ contact: { id: 88, name: '', first_name: 'Sam', last_name: 'Ortiz', email: '' } })
    expect(entry.contact.avatar_url).toBe('https://cdn.test/avatars/88.png')
  })

  it('uses the stored contact when the name is one the business already has', async () => {
    const stored = contactFixture({ id: 51, name: 'Home Depot', email: 'pro@homedepot.test' })
    const server = mockServer({
      'POST /api/v3/1/contacts': failFields({ name: 'Contact name is already in use.' }),
      'GET /api/v3/1/contacts': page([contactFixture({ id: 60, name: 'Home Depot Pro' }), stored], { limit: 0, lastPage: false }),
      'POST /api/v3/1/ledger': { status: 201, body: rawEntryFixture() },
    })
    await createLedger(expenseInput({ contact: { name: 'Home Depot' } }))
    expect(server.calls('GET /api/v3/1/contacts')[0].query).toEqual({ page: '1', limit: '0', search: 'Home Depot' })
    expect(server.calls('POST /api/v3/1/ledger')[0].body).toMatchObject({ contact: { id: 51, name: 'Home Depot', first_name: '', last_name: '', email: 'pro@homedepot.test' } })
  })

  it('shows a refused contact next to the contact field and saves nothing', async () => {
    const server = mockServer({
      'POST /api/v3/1/contacts': failFields({ name: 'Contact name is already in use.' }),
      'GET /api/v3/1/contacts': page([]),
    })
    await expect(createLedger(expenseInput({ contact: { name: 'Ghost' } }))).rejects.toMatchObject({ status: 400, message: 'Contact name is already in use.', fields: { contact: 'Contact name is already in use.' } })
    expect(server.calls('POST /api/v3/1/ledger')).toHaveLength(0)
    expect(track).not.toHaveBeenCalled()
  })

  it('refuses a form with gaps before anything is sent', async () => {
    const server = mockServer()
    await expect(createLedger(expenseInput({ amount: 0, contact: {} }))).rejects.toMatchObject({ fields: { amount: 'Please enter an amount above zero.', contact: 'Please choose a contact.' } })
    expect(server.requests).toHaveLength(0)
  })

  it('throws the server\'s message for each field and records nothing', async () => {
    mockServer({ 'POST /api/v3/1/ledger': failFields({ category: 'Category name is required.', date: 'The date field is required.' }) })
    await expect(createLedger(expenseInput())).rejects.toMatchObject({ status: 400, fields: { category: 'Category name is required.', date: 'The date field is required.' } })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('updateLedger', () => {
  it('puts the whole entry, with its id and its maker in the body, then reads it fresh', async () => {
    const server = mockServer({
      'PUT /api/v3/1/ledger/912': json({ ...EXPENSE_BODY, id: 912, files: [{ id: 120, url: '' }] }),
      'GET /api/v3/1/ledger/912': json(rawEntryFixture({ note: 'Read fresh' })),
    })
    const entry = await updateLedger(912, expenseInput({ addedById: 7 }))
    expect(server.requests.map((request) => `${request.method} ${request.path}`)).toEqual(['PUT /api/v3/1/ledger/912', 'GET /api/v3/1/ledger/912'])
    expect(server.requests[0].body).toEqual({ ...EXPENSE_BODY, id: 912, added_by_id: 7 })
    expect(entry.note).toBe('Read fresh')
    expect(entry.files[0].url).toBe('https://cdn.test/120_receipt.pdf?sig=1')
    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenCalledWith('ledger-update')
  })

  it('sends empty lists when the labels and files were all removed', async () => {
    const server = mockServer({ 'PUT /api/v3/1/ledger/912': json({}), 'GET /api/v3/1/ledger/912': json(rawEntryFixture({ labels: [], files: [] })) })
    await updateLedger(912, expenseInput({ addedById: 7, labels: [], files: [] }))
    expect(server.requests[0].body).toMatchObject({ labels: [], files: [] })
  })

  it('looks up who made the entry when the form does not say, so the server does not forget it', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger/912': json(rawEntryFixture({ added_by_id: 12 })), 'PUT /api/v3/1/ledger/912': json({}) })
    await updateLedger(912, expenseInput())
    expect(server.requests.map((request) => request.method)).toEqual(['GET', 'PUT', 'GET'])
    expect(server.calls('PUT /api/v3/1/ledger/912')[0].body).toMatchObject({ id: 912, added_by_id: 12 })
  })

  it('returns what was saved when the fresh read fails, because the save went through', async () => {
    let reads = 0
    mockServer({
      'PUT /api/v3/1/ledger/912': json(rawEntryFixture({ labels: null, files: null })),
      'GET /api/v3/1/ledger/912': () => (++reads > 0 ? fail('Ledger entry not found.') : json({})),
    })
    const entry = await updateLedger(912, expenseInput({ addedById: 7 }))
    expect(entry).toMatchObject({ id: 912, labels: [], files: [], category: { type: 'expense' } })
    expect(track).toHaveBeenCalledWith('ledger-update')
  })

  it('throws what the server said and records nothing', async () => {
    mockServer({ 'PUT /api/v3/1/ledger/912': fail('Ledger entry not found.') })
    await expect(updateLedger(912, expenseInput({ addedById: 7 }))).rejects.toMatchObject({ status: 400, message: 'Ledger entry not found.' })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('deleteLedger', () => {
  it('deletes the entry and records it', async () => {
    const server = mockServer({ 'DELETE /api/v3/1/ledger/912': NO_CONTENT })
    await expect(deleteLedger(912)).resolves.toBeUndefined()
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].body).toBeUndefined()
    expect(track).toHaveBeenCalledWith('ledger-delete')
  })

  it('throws what the server said and records nothing', async () => {
    mockServer({ 'DELETE /api/v3/1/ledger/912': fail('Ledger entry not found.') })
    await expect(deleteLedger(912)).rejects.toMatchObject({ message: 'Ledger entry not found.' })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('deleteLedgers', () => {
  it('deletes each entry once and records each', async () => {
    const routes = Object.fromEntries([1, 2, 3, 4, 5, 6].map((id) => [`DELETE /api/v3/1/ledger/${id}`, NO_CONTENT]))
    const server = mockServer(routes)
    const result = await deleteLedgers([1, 2, 3, 4, 5, 6, 3])
    expect(result.deleted.toSorted((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6])
    expect(result.failed).toEqual([])
    expect(server.requests).toHaveLength(6)
    expect(track).toHaveBeenCalledTimes(6)
  })

  it('goes on past one that fails and says which it was', async () => {
    mockServer({ 'DELETE /api/v3/1/ledger/1': NO_CONTENT, 'DELETE /api/v3/1/ledger/2': fail('Ledger entry not found.'), 'DELETE /api/v3/1/ledger/3': NO_CONTENT })
    const result = await deleteLedgers([1, 2, 3])
    expect(result.deleted.toSorted((a, b) => a - b)).toEqual([1, 3])
    expect(result.failed).toHaveLength(1)
    expect(result.failed[0]).toMatchObject({ id: 2, error: { message: 'Ledger entry not found.' } })
    expect(track).toHaveBeenCalledTimes(2)
  })

  it('does nothing for an empty list', async () => {
    const server = mockServer()
    expect(await deleteLedgers([])).toEqual({ deleted: [], failed: [] })
    expect(server.requests).toHaveLength(0)
  })
})

describe('getLedgerSummary', () => {
  it('asks without a type for all entries, and with one for a side of the books', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger-summary': json({ years: [{ year: 2026, count: 148 }], labels: [{ id: 4, name: 'Shop', count: 12 }], categories: [{ id: 9, name: 'Supplies', count: 31 }] }) })
    const summary = await getLedgerSummary()
    await getLedgerSummary('income')
    await getLedgerSummary('all')
    expect(server.requests.map((request) => request.query)).toEqual([{}, { type: 'income' }, {}])
    expect(summary).toEqual({ years: [{ year: 2026, count: 148 }], labels: [{ id: 4, name: 'Shop', count: 12 }], categories: [{ id: 9, name: 'Supplies', count: 31 }] })
  })

  it('turns the nulls the server sends for "none" into empty lists', async () => {
    mockServer({ 'GET /api/v3/1/ledger-summary': json({ years: null, labels: null, categories: null }) })
    expect(await getLedgerSummary()).toEqual({ years: [], labels: [], categories: [] })
  })
})

describe('getLedgerPlSummary', () => {
  it('sends the same filters as the list, without a page', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger-pl-summary': json({ income: 12840.5, expense: 0, profit: 12840.5 }) })
    const totals = await getLedgerPlSummary({ type: 'income', categoryId: 21, year: 2026 })
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].query).toEqual({ type: 'income', category_id: '21', start_date: '2026-01-01', end_date: '2027-01-01' })
    expect(totals).toEqual({ income: 12840.5, expense: 0, profit: 12840.5 })
  })

  it('puts back the cent the server cuts off a total below zero', async () => {
    mockServer({ 'GET /api/v3/1/ledger-pl-summary': json({ income: 100, expense: -300.24, profit: -200.24 }) })
    expect(await getLedgerPlSummary()).toEqual({ income: 100, expense: -300.25, profit: -200.25 })
  })

  it('works out the profit from the two totals', async () => {
    mockServer({ 'GET /api/v3/1/ledger-pl-summary': json({ income: 12840.5, expense: -9310.23, profit: 3530.27 }) })
    expect(await getLedgerPlSummary()).toEqual({ income: 12840.5, expense: -9310.24, profit: 3530.26 })
  })

  it('reads an empty answer as zeros', async () => {
    mockServer({ 'GET /api/v3/1/ledger-pl-summary': { status: 200 } })
    expect(await getLedgerPlSummary()).toEqual({ income: 0, expense: 0, profit: 0 })
  })

  it('is all zeros for a search that matches no contact, which the server would ignore', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger-pl-summary': json({ income: 500, expense: -99.99, profit: 400.01 }), 'GET /api/v3/1/contacts': page([]) })
    expect(await getLedgerPlSummary({ search: ' zzz ' })).toEqual({ income: 0, expense: 0, profit: 0 })
    expect(server.calls('GET /api/v3/1/contacts')[0].query).toEqual({ search: 'zzz', limit: '1' })
    expect(server.calls('GET /api/v3/1/ledger-pl-summary')[0].query).toEqual({ search: 'zzz' })
  })

  it('gives the real totals for a search that matches a contact', async () => {
    mockServer({ 'GET /api/v3/1/ledger-pl-summary': json({ income: 500, expense: -99.99, profit: 400.01 }), 'GET /api/v3/1/contacts': page([contactFixture()], { limit: 1 }) })
    expect(await getLedgerPlSummary({ search: 'depot' })).toEqual({ income: 500, expense: -100, profit: 400 })
  })

  it('is all zeros for labels that no entry carries, which the server would ignore', async () => {
    const server = mockServer({
      'GET /api/v3/1/ledger-pl-summary': json({ income: 500, expense: 0, profit: 500 }),
      'GET /api/v3/1/ledger-summary': json({ years: [], labels: [{ id: 4, name: 'Shop', count: 2 }], categories: [] }),
    })
    expect(await getLedgerPlSummary({ labelIds: [77] })).toEqual({ income: 0, expense: 0, profit: 0 })
    expect(server.calls('GET /api/v3/1/ledger-summary')[0].query).toEqual({})
    expect(server.calls('GET /api/v3/1/ledger-pl-summary')[0].query).toEqual({ label_ids: '77' })
  })

  it('gives the real totals for labels that entries carry', async () => {
    mockServer({
      'GET /api/v3/1/ledger-pl-summary': json({ income: 500, expense: 0, profit: 500 }),
      'GET /api/v3/1/ledger-summary': json({ years: null, labels: [{ id: 4, name: 'Shop', count: 2 }], categories: null }),
    })
    expect(await getLedgerPlSummary({ labelIds: [77, 4] })).toEqual({ income: 500, expense: 0, profit: 500 })
  })

  it('throws what the server said', async () => {
    mockServer({ 'GET /api/v3/1/ledger-pl-summary': fail('Error with category_id') })
    await expect(getLedgerPlSummary()).rejects.toMatchObject({ message: 'Error with category_id' })
  })
})

describe('the ledger hooks', () => {
  it('useLedgerList loads a page under a "ledger" key', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger': page([rawEntryFixture()], { total: 1 }) })
    const { result, client } = renderApiHook(() => useLedgerList({ type: 'expense', page: 2 }))
    await waitFor(() => expect(result.current.data?.items).toHaveLength(1))
    expect(server.requests[0].query).toEqual({ page: '2', type: 'expense' })
    expect(client.getQueryData(['account', 1, 'ledger', 'list', { type: 'expense', page: 2 }])).toBeDefined()
  })

  it('useLedgerInfinite adds a page each time more is asked for', async () => {
    const server = mockServer({
      'GET /api/v3/1/ledger': (request) => (request.query.page === '1' ? page([rawEntryFixture({ id: 1 }), rawEntryFixture({ id: 2 })], { lastPage: false, total: 3 }) : page([rawEntryFixture({ id: 3 })], { lastPage: true, total: 3 })),
    })
    const { result, client } = renderApiHook(() => useLedgerInfinite({ search: 'depot' }))
    await waitFor(() => expect(result.current.data?.items).toHaveLength(2))
    expect(result.current.hasNextPage).toBe(true)
    await act(async () => void (await result.current.fetchNextPage()))
    await waitFor(() => expect(result.current.data?.items.map((entry) => entry.id)).toEqual([1, 2, 3]))
    expect(result.current.data?.total).toBe(3)
    expect(result.current.hasNextPage).toBe(false)
    expect(server.requests.map((request) => request.query)).toEqual([
      { page: '1', search: 'depot' },
      { page: '2', search: 'depot' },
    ])
    expect(client.getQueryState(['account', 1, 'ledger', 'infinite', { search: 'depot' }])).toBeDefined()
  })

  it('useLedgerEntry waits for an id', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger/912': json(rawEntryFixture()) })
    const { result, rerender } = renderApiHook(({ id }: { id: number | null } = { id: null }) => useLedgerEntry(id))
    await Promise.resolve()
    expect(server.requests).toHaveLength(0)
    rerender({ id: 912 })
    await waitFor(() => expect(result.current.data?.id).toBe(912))
  })

  it('useLedgerSummary and useLedgerPlSummary load under "ledger" keys', async () => {
    mockServer({ 'GET /api/v3/1/ledger-summary': json({ years: null, labels: null, categories: null }), 'GET /api/v3/1/ledger-pl-summary': json({ income: 10, expense: 0, profit: 10 }) })
    const { result, client } = renderApiHook(() => ({ summary: useLedgerSummary('income'), totals: useLedgerPlSummary({ type: 'income' }) }))
    await waitFor(() => expect(result.current.totals.data).toEqual({ income: 10, expense: 0, profit: 10 }))
    await waitFor(() => expect(result.current.summary.data).toEqual({ years: [], labels: [], categories: [] }))
    expect(client.getQueryData(['account', 1, 'ledger', 'summary', 'income'])).toBeDefined()
    expect(client.getQueryData(['account', 1, 'ledger', 'pl-summary', { type: 'income' }])).toBeDefined()
  })
})
