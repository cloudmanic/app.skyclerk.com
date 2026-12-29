//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { track } from '../lib/analytics'
import { signInForTest } from '../test/render'
import { fail, json, mockServer, page } from '../test/server'
import {
  addSnapClerkByFileId,
  freshSnapClerkFile,
  getSnapClerkUsage,
  listSnapClerk,
  SNAPCLERK_PAGE_SIZE,
  snapReceipt,
  useSnapClerkInfinite,
  useSnapClerkList,
  useSnapClerkUsage,
} from './snapclerk'
import { fileFixture, renderApiHook } from './testing'
import type { SnapClerk } from './types'

vi.mock('../lib/analytics', () => ({ identify: vi.fn(), resetAnalytics: vi.fn(), track: vi.fn() }))

/** A receipt as the server sends one. */
function receipt(overrides: Partial<SnapClerk> = {}): SnapClerk {
  return {
    id: 300,
    account_id: 1,
    added_by_id: 7,
    status: 'Pending',
    file_id: 120,
    file: fileFixture(),
    ledger_id: 0,
    amount: 0,
    contact: '',
    category: '',
    labels: '',
    note: '',
    lat: 0,
    lon: 0,
    created_at: '2026-12-21T16:40:00Z',
    processed_at: '0001-01-01T00:00:00Z',
    ...overrides,
  } as SnapClerk
}

beforeEach(() => {
  vi.mocked(track).mockClear()
  signInForTest()
})

describe('listSnapClerk', () => {
  it('asks for the newest receipts first', async () => {
    const server = mockServer({ 'GET /api/v3/1/snapclerk': page([receipt()], { lastPage: false, total: 40 }) })
    const result = await listSnapClerk()
    expect(server.requests[0].query).toEqual({ page: '1', limit: String(SNAPCLERK_PAGE_SIZE), order: 'SnapClerkId', sort: 'DESC' })
    expect(result).toMatchObject({ lastPage: false, total: 40 })
    expect(result.items[0].file.url).toBe('https://cdn.test/120_receipt.pdf?sig=1')
  })

  it('sends the page and the size asked for', async () => {
    const server = mockServer({ 'GET /api/v3/1/snapclerk': page([]) })
    await listSnapClerk({ page: 3, limit: 100 })
    expect(server.requests[0].query).toMatchObject({ page: '3', limit: '100' })
  })

  it('reads "never" for a receipt that has not been read yet, and keeps a real time', async () => {
    mockServer({ 'GET /api/v3/1/snapclerk': page([receipt(), receipt({ id: 301, status: 'Processed', ledger_id: 912, processed_at: '2026-12-22T09:00:00Z' })]) })
    const result = await listSnapClerk()
    expect(result.items.map((item) => item.processed_at)).toEqual([null, '2026-12-22T09:00:00Z'])
  })

  it('ends an empty list', async () => {
    mockServer({ 'GET /api/v3/1/snapclerk': page([], { lastPage: false }) })
    expect(await listSnapClerk()).toMatchObject({ items: [], lastPage: true })
  })

  it('throws what the server said', async () => {
    mockServer({ 'GET /api/v3/1/snapclerk': fail('Something went wrong.', 500) })
    await expect(listSnapClerk()).rejects.toMatchObject({ status: 500 })
  })
})

describe('getSnapClerkUsage', () => {
  it('returns this month\'s count as a number', async () => {
    const server = mockServer({ 'GET /api/v3/1/snapclerk/usage': json({ count: 37 }) })
    expect(await getSnapClerkUsage()).toBe(37)
    expect(server.requests[0].query).toEqual({})
  })

  it('reads a missing count as zero', async () => {
    mockServer({ 'GET /api/v3/1/snapclerk/usage': json({}) })
    expect(await getSnapClerkUsage()).toBe(0)
  })
})

describe('addSnapClerkByFileId', () => {
  it('posts only the file id when nothing else is known', async () => {
    const server = mockServer({ 'POST /api/v3/1/snapclerk/add-by-file-id': { status: 201, body: receipt() } })
    const added = await addSnapClerkByFileId(120)
    expect(server.requests[0].body).toEqual({ file_id: 120 })
    expect(added.id).toBe(300)
    expect(added.processed_at).toBeNull()
  })

  it('records the receipt', async () => {
    mockServer({ 'POST /api/v3/1/snapclerk/add-by-file-id': { status: 201, body: receipt() } })
    await addSnapClerkByFileId(120)
    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenCalledWith('snapclerk-create')
  })

  it('sends what the person said about the receipt, and leaves blanks out', async () => {
    const server = mockServer({ 'POST /api/v3/1/snapclerk/add-by-file-id': { status: 201, body: receipt() } })
    await addSnapClerkByFileId(120, { note: ' Lunch ', contact: ' Cafe Luna ', category: '  ', labels: [' Travel ', '', 'Q4'], amount: 23.5, lat: '45.52', lon: '-122.68' })
    expect(server.requests[0].body).toEqual({ file_id: 120, note: 'Lunch', contact: 'Cafe Luna', labels: 'Travel,Q4', amount: 23.5, lat: '45.52', lon: '-122.68' })
  })

  it('takes the labels as one text too', async () => {
    const server = mockServer({ 'POST /api/v3/1/snapclerk/add-by-file-id': { status: 201, body: receipt() } })
    await addSnapClerkByFileId(120, { labels: ' Travel,Q4 ' })
    expect(server.requests[0].body).toEqual({ file_id: 120, labels: 'Travel,Q4' })
  })

  it('throws what the server said and records nothing', async () => {
    mockServer({ 'POST /api/v3/1/snapclerk/add-by-file-id': fail('File not found.') })
    await expect(addSnapClerkByFileId(5)).rejects.toMatchObject({ status: 400, message: 'File not found.' })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('snapReceipt', () => {
  it('uploads the file, then asks for it to be read', async () => {
    const server = mockServer({
      'POST /api/v3/1/files': { status: 201, body: fileFixture({ id: 555 }) },
      'POST /api/v3/1/snapclerk/add-by-file-id': { status: 201, body: receipt({ file_id: 555 }) },
    })
    const added = await snapReceipt(new File(['receipt'], 'lunch.jpg', { type: 'image/jpeg' }), { note: 'Lunch' })
    expect(server.requests.map((request) => request.path)).toEqual(['/api/v3/1/files', '/api/v3/1/snapclerk/add-by-file-id'])
    expect(server.requests[1].body).toEqual({ file_id: 555, note: 'Lunch' })
    expect(added.id).toBe(300)
    expect(vi.mocked(track).mock.calls.map(([event]) => event)).toEqual(['file-upload', 'snapclerk-create'])
  })

  it('stops when the upload is refused', async () => {
    const server = mockServer()
    await expect(snapReceipt(new File(['notes'], 'notes.txt', { type: 'text/plain' }))).rejects.toMatchObject({ fields: { file: 'Only JPEG, PNG, GIF and PDF files can be uploaded.' } })
    expect(server.requests).toHaveLength(0)
  })
})

describe('freshSnapClerkFile', () => {
  it('reads the page the receipt was on and returns its file with new links', async () => {
    const server = mockServer({ 'GET /api/v3/1/snapclerk': page([receipt({ file: fileFixture({ url: 'https://cdn.test/120_receipt.pdf?sig=2' }) })]) })
    const file = await freshSnapClerkFile(300, { page: 2 })
    expect(file.url).toBe('https://cdn.test/120_receipt.pdf?sig=2')
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].query).toMatchObject({ page: '2', limit: '25' })
  })

  it('looks on the next pages, where newer receipts push an older one', async () => {
    const server = mockServer({
      'GET /api/v3/1/snapclerk': (request) => (request.query.page === '1' ? page([receipt({ id: 301 })], { lastPage: false }) : page([receipt({ id: 300 })], { lastPage: true })),
    })
    expect((await freshSnapClerkFile(300)).id).toBe(120)
    expect(server.requests.map((request) => request.query.page)).toEqual(['1', '2'])
  })

  it('says so when the receipt is on no page', async () => {
    const server = mockServer({ 'GET /api/v3/1/snapclerk': page([receipt({ id: 301 })], { lastPage: true }) })
    await expect(freshSnapClerkFile(300)).rejects.toMatchObject({ status: 404, message: 'This receipt could not be found.' })
    expect(server.requests).toHaveLength(1)
  })

  it('gives up after twenty pages', async () => {
    const server = mockServer({ 'GET /api/v3/1/snapclerk': page([receipt({ id: 301 })], { lastPage: false }) })
    await expect(freshSnapClerkFile(300)).rejects.toMatchObject({ status: 404 })
    expect(server.requests).toHaveLength(20)
  })
})

describe('the receipt hooks', () => {
  it('useSnapClerkList and useSnapClerkUsage load under "snapclerk" keys', async () => {
    mockServer({ 'GET /api/v3/1/snapclerk': page([receipt()]), 'GET /api/v3/1/snapclerk/usage': json({ count: 37 }) })
    const { result, client } = renderApiHook(() => ({ list: useSnapClerkList({ page: 1 }), usage: useSnapClerkUsage() }))
    await waitFor(() => expect(result.current.usage.data).toBe(37))
    await waitFor(() => expect(result.current.list.data?.items).toHaveLength(1))
    expect(client.getQueryData(['account', 1, 'snapclerk', 'list', { page: 1 }])).toBeDefined()
    expect(client.getQueryData(['account', 1, 'snapclerk', 'usage'])).toBe(37)
  })

  it('useSnapClerkInfinite adds a page each time more is asked for', async () => {
    const server = mockServer({
      'GET /api/v3/1/snapclerk': (request) => (request.query.page === '1' ? page([receipt({ id: 302 }), receipt({ id: 301 })], { lastPage: false, total: 3, limit: 2 }) : page([receipt({ id: 300 })], { lastPage: true, total: 3, limit: 2 })),
    })
    const { result, client } = renderApiHook(() => useSnapClerkInfinite(2))
    await waitFor(() => expect(result.current.data?.items).toHaveLength(2))
    await act(async () => void (await result.current.fetchNextPage()))
    await waitFor(() => expect(result.current.data?.items.map((item) => item.id)).toEqual([302, 301, 300]))
    expect(result.current.hasNextPage).toBe(false)
    expect(server.requests.map((request) => request.query)).toEqual([
      { page: '1', limit: '2', order: 'SnapClerkId', sort: 'DESC' },
      { page: '2', limit: '2', order: 'SnapClerkId', sort: 'DESC' },
    ])
    expect(client.getQueryState(['account', 1, 'snapclerk', 'infinite', 2])).toBeDefined()
  })
})
