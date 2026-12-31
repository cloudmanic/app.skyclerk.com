//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderApiHook } from '../../api/testing'
import { ApiError } from '../../lib/api'
import { SNAPCLERK_PAGE_SIZE, useSnapClerkInfinite } from '../../api/snapclerk'
import { renderScreen, signInForTest } from '../../test/render'
import { fail, mockServer, page } from '../../test/server'
import { pendingReceipt, processedReceipt, receiptFile } from './testing'
import { findReceipt, RELOAD_MS, useReceipt } from './useReceipt'

const LIST = 'GET /api/v3/1/snapclerk'

/** Draws the status of one receipt, or what is known when there is none. */
function Probe({ id }: { id: number }) {
  const { receipt, isLoading } = useReceipt(id)
  return <p data-testid="probe">{receipt?.status ?? (isLoading ? 'loading' : 'missing')}</p>
}

/** Opens a receipt only once the list is on screen, as a click on a row does. */
function AfterList({ id }: { id: number }) {
  const list = useSnapClerkInfinite(SNAPCLERK_PAGE_SIZE)
  return list.isSuccess ? <Probe id={id} /> : null
}

describe('findReceipt', () => {
  beforeEach(() => signInForTest())

  it('finds a receipt on the first page, asking for the most the server gives', async () => {
    const server = mockServer({ [LIST]: page([pendingReceipt(9), pendingReceipt(8)]) })
    expect((await findReceipt(8)).id).toBe(8)
    expect(server.calls(LIST)).toHaveLength(1)
    expect(server.calls(LIST)[0].query).toMatchObject({ page: '1', limit: '100' })
  })

  it('reads on to the next page for an older receipt', async () => {
    const server = mockServer({
      [LIST]: (request) => (request.query.page === '1' ? page([pendingReceipt(9), pendingReceipt(8)], { lastPage: false, total: 4 }) : page([pendingReceipt(7), pendingReceipt(6)], { total: 4 })),
    })
    expect((await findReceipt(6)).id).toBe(6)
    expect(server.calls(LIST).map((call) => call.query.page)).toEqual(['1', '2'])
  })

  it('stops as soon as the list is past the id', async () => {
    const server = mockServer({ [LIST]: page([pendingReceipt(9), pendingReceipt(5)], { lastPage: false, total: 400 }) })
    await expect(findReceipt(7)).rejects.toMatchObject({ status: 404, message: 'We could not find this receipt.' })
    expect(server.calls(LIST)).toHaveLength(1)
  })

  it('says a receipt is not there when the list ends without it', async () => {
    mockServer({ [LIST]: page([]) })
    await expect(findReceipt(3)).rejects.toBeInstanceOf(ApiError)
  })

  it('gives up after a fixed number of pages when the server never says it is done', async () => {
    const server = mockServer({ [LIST]: page([pendingReceipt(900)], { lastPage: false, total: 9999 }) })
    await expect(findReceipt(3)).rejects.toMatchObject({ status: 404 })
    expect(server.calls(LIST)).toHaveLength(20)
  })
})

describe('useReceipt', () => {
  it('shows the copy from the loaded list without asking for the receipt again', async () => {
    const server = mockServer({ [LIST]: page([pendingReceipt(9), pendingReceipt(8)]) })
    renderScreen(<AfterList id={8} />)
    expect(await screen.findByTestId('probe')).toHaveTextContent('Pending')
    // Nothing but the list's own page of 25 was read: there was no search for the receipt.
    expect(server.calls(LIST).some((call) => call.query.limit !== '25')).toBe(false)
  })

  it('finds a receipt opened before the list has loaded', async () => {
    mockServer({ [LIST]: page([pendingReceipt(9), pendingReceipt(8)]) })
    const { result } = renderApiHook(() => useReceipt(8))
    expect(result.current.isLoading).toBe(true)
    await waitFor(() => expect(result.current.receipt?.id).toBe(8))
    expect(result.current.error).toBeNull()
    expect(result.current.loadedAt).toBeGreaterThan(0)
  })

  it('looks for a receipt the list does not have', async () => {
    const server = mockServer({
      [LIST]: (request) => (request.query.limit === '25' ? page([pendingReceipt(50)], { lastPage: false, total: 60 }) : page([pendingReceipt(50), processedReceipt(4)], { total: 60 })),
    })
    const { result } = renderApiHook(() => useReceipt(4))
    await waitFor(() => expect(result.current.receipt?.id).toBe(4))
    expect(result.current.receipt?.status).toBe('Processed')
    expect(server.calls(LIST).some((call) => call.query.limit === '100')).toBe(true)
  })

  it('reports a receipt that is not there', async () => {
    mockServer({ [LIST]: page([pendingReceipt(9)]) })
    const { result } = renderApiHook(() => useReceipt(2))
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.receipt).toBeUndefined()
    expect(result.current.error).toMatchObject({ status: 404 })
  })

  it('reports the server failing', async () => {
    mockServer({ [LIST]: fail('The server is having a bad day.', 500) })
    const { result } = renderApiHook(() => useReceipt(2))
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.error).toMatchObject({ message: 'The server is having a bad day.' })
  })

  it('does not ask the server about an id that cannot be one', async () => {
    const server = mockServer({ [LIST]: page([pendingReceipt(9)]) })
    const { result } = renderApiHook(() => useReceipt(Number('abc')))
    await waitFor(() => expect(server.calls(LIST)).toHaveLength(1))
    expect(result.current.isLoading).toBe(false)
    expect(result.current.error).toMatchObject({ status: 404 })
    expect(server.calls(LIST).every((call) => call.query.limit === '25')).toBe(true)
  })

  it('reloads on request and returns the receipt with new file links', async () => {
    let sig = 1
    mockServer({ [LIST]: () => page([pendingReceipt(8, { file: receiptFile(77, { url: `https://cdn.test/77.jpg?sig=${sig++}` }) })]) })
    const { result } = renderApiHook(() => useReceipt(8))
    await waitFor(() => expect(result.current.receipt).toBeDefined())
    await waitFor(() => expect(sig).toBe(3))
    const before = result.current.loadedAt
    let reloaded = ''
    await act(async () => {
      reloaded = (await result.current.reload()).file.url
    })
    expect(reloaded).toBe('https://cdn.test/77.jpg?sig=3')
    await waitFor(() => expect(result.current.receipt?.file.url).toBe(reloaded))
    expect(result.current.loadedAt).toBeGreaterThanOrEqual(before)
  })

  it('throws from reload when the server fails, so the caller can say so', async () => {
    const server = mockServer({ [LIST]: page([pendingReceipt(8)]) })
    const { result } = renderApiHook(() => useReceipt(8))
    await waitFor(() => expect(result.current.receipt?.id).toBe(8))
    server.on({ [LIST]: fail('No luck.', 500) })
    await act(async () => {
      await expect(result.current.reload()).rejects.toMatchObject({ message: 'No luck.' })
    })
    // The receipt already on screen stays.
    expect(result.current.receipt?.id).toBe(8)
  })

  it('loads an open receipt again before its file links can stop working', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const server = mockServer({ [LIST]: page([pendingReceipt(8)]) })
    const { result } = renderApiHook(() => useReceipt(8))
    await waitFor(() => expect(result.current.receipt?.id).toBe(8))
    const before = server.calls(LIST).filter((call) => call.query.limit === '100').length
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RELOAD_MS + 1000)
    })
    expect(server.calls(LIST).filter((call) => call.query.limit === '100').length).toBe(before + 1)
    expect(RELOAD_MS).toBeLessThan(5 * 60_000)
  })

  it('follows the list when the list sees the receipt change', async () => {
    const server = mockServer({ [LIST]: page([pendingReceipt(8)]) })
    const { result, client } = renderApiHook(() => useReceipt(8))
    await waitFor(() => expect(result.current.receipt?.status).toBe('Pending'))
    server.on({ [LIST]: (request) => (request.query.limit === '25' ? page([processedReceipt(8)]) : page([pendingReceipt(8)])) })
    await act(async () => {
      await client.refetchQueries({ predicate: (query) => query.queryKey.includes('infinite') })
    })
    await waitFor(() => expect(result.current.receipt?.status).toBe('Processed'))
  })
})
