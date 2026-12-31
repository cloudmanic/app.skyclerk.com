//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { signInForTest } from '../test/render'
import { json, mockServer, page } from '../test/server'
import { cleanCategory, cleanEntry, cleanUser, getEveryPage, getPage, orEmpty, realTime, roundCents, type RawLedgerEntry } from './normalize'
import { rawEntryFixture } from './testing'

describe('orEmpty', () => {
  it('keeps a list and turns anything else into an empty one', () => {
    expect(orEmpty([1, 2])).toEqual([1, 2])
    expect(orEmpty(null)).toEqual([])
    expect(orEmpty(undefined)).toEqual([])
  })
})

describe('realTime', () => {
  it('keeps a real time', () => {
    expect(realTime('2026-12-21T16:40:00Z')).toBe('2026-12-21T16:40:00Z')
  })

  it.each(['0001-01-01T00:00:00Z', '0001-01-01 00:00:00+00:00', '', null, undefined])('reads %j as never', (value) => {
    expect(realTime(value)).toBeNull()
  })
})

describe('roundCents', () => {
  it('rounds the long tails the server leaves on sums', () => {
    expect(roundCents(1200.1000000000001)).toBe(1200.1)
    expect(roundCents(-1933.0199999999998)).toBe(-1933.02)
    expect(roundCents(0.125)).toBe(0.13)
    expect(roundCents(-0.125)).toBe(-0.13)
  })

  it('reads a missing or broken number as zero, never as minus zero', () => {
    expect(roundCents(null)).toBe(0)
    expect(roundCents(undefined)).toBe(0)
    expect(roundCents(Number.NaN)).toBe(0)
    expect(Object.is(roundCents(-0.001), 0)).toBe(true)
  })
})

describe('getPage', () => {
  it('asks for the path with its query and reads the paging headers', async () => {
    signInForTest()
    const server = mockServer({ 'GET /api/v3/1/things': page([{ id: 1 }, { id: 2 }], { lastPage: false, total: 60, limit: 2, offset: 2 }) })
    const result = await getPage<{ id: number }>('/things', { page: 2, search: 'a', skip: undefined })
    expect(server.requests[0].query).toEqual({ page: '2', search: 'a' })
    expect(result).toEqual({ items: [{ id: 1 }, { id: 2 }], lastPage: false, total: 60, limit: 2, offset: 2 })
  })

  it('treats an empty page as the last one even when the server says more follow', async () => {
    signInForTest()
    mockServer({ 'GET /api/v3/1/things': page([], { lastPage: false, total: 0 }) })
    expect((await getPage('/things')).lastPage).toBe(true)
  })

  it('treats a list sent whole, with no page size, as the last page', async () => {
    signInForTest()
    mockServer({ 'GET /api/v3/1/things': page([{ id: 1 }], { lastPage: false, total: 1, limit: 0 }) })
    expect((await getPage('/things')).lastPage).toBe(true)
  })

  it('reads an empty answer as an empty last page', async () => {
    signInForTest()
    mockServer({ 'GET /api/v3/1/things': { status: 200 } })
    expect(await getPage('/things')).toMatchObject({ items: [], lastPage: true, total: 0 })
  })
})

describe('getEveryPage', () => {
  it('reads page after page until the last one', async () => {
    signInForTest()
    const server = mockServer({
      'GET /api/v3/1/things': (request) => (request.query.page === '1' ? page([{ id: 1 }], { lastPage: false, limit: 1, total: 2 }) : page([{ id: 2 }], { lastPage: true, limit: 1, total: 2 })),
    })
    expect(await getEveryPage('/things', { type: 'income' })).toEqual([{ id: 1 }, { id: 2 }])
    expect(server.requests.map((request) => request.query)).toEqual([
      { type: 'income', page: '1' },
      { type: 'income', page: '2' },
    ])
  })

  it('stops after one request when the answer has no paging headers', async () => {
    signInForTest()
    const server = mockServer({ 'GET /api/v3/1/things': json([{ id: 1 }]) })
    expect(await getEveryPage('/things')).toEqual([{ id: 1 }])
    expect(server.requests).toHaveLength(1)
  })

  it('gives up after ten pages when the server never says "last"', async () => {
    signInForTest()
    const server = mockServer({ 'GET /api/v3/1/things': page([{ id: 1 }], { lastPage: false, limit: 1, total: 99 }) })
    expect(await getEveryPage('/things')).toHaveLength(10)
    expect(server.requests).toHaveLength(10)
  })
})

describe('cleanCategory', () => {
  it.each([
    ['1', 'expense'],
    ['2', 'income'],
    [1, 'expense'],
    [2, 'income'],
    ['expense', 'expense'],
    ['income', 'income'],
    ['', 'expense'],
    [null, 'expense'],
  ] as const)('reads the kind %j as %s', (type, kind) => {
    expect(cleanCategory({ id: 9, name: 'Supplies', type }).type).toBe(kind)
  })

  it('keeps the rest of the category and survives a missing one', () => {
    expect(cleanCategory({ id: 9, account_id: 1, name: 'Supplies', type: '1', count: 3 })).toEqual({ id: 9, account_id: 1, name: 'Supplies', type: 'expense', count: 3 })
    expect(cleanCategory(null)).toEqual({ id: 0, name: '', type: 'expense' })
  })
})

describe('cleanEntry', () => {
  it('turns the category kind into a word and keeps everything else', () => {
    const entry = cleanEntry(rawEntryFixture() as unknown as RawLedgerEntry)
    expect(entry.category).toEqual({ id: 9, account_id: 1, name: 'Supplies', type: 'expense', count: 0 })
    expect(entry.amount).toBe(-84.12)
    expect(entry.labels).toHaveLength(1)
    expect(entry.files[0].id).toBe(120)
  })

  it('turns null lists and a missing note into empty ones', () => {
    const entry = cleanEntry(rawEntryFixture({ labels: null, files: null, note: undefined }) as unknown as RawLedgerEntry)
    expect(entry.labels).toEqual([])
    expect(entry.files).toEqual([])
    expect(entry.note).toBe('')
  })
})

describe('cleanUser', () => {
  it('shows escaped names as typed', () => {
    expect(cleanUser({ id: 7, first_name: 'Se&#225;n', last_name: 'O&#39;Brien', email: 's@example.com', accounts: null })).toEqual({
      id: 7,
      first_name: 'Seán',
      last_name: "O'Brien",
      email: 's@example.com',
      accounts: null,
    })
  })

  it('gives an empty person for one who is gone', () => {
    expect(cleanUser(null)).toEqual({ id: 0, first_name: '', last_name: '', email: '' })
  })
})
