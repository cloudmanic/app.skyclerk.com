//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fileFixture } from '../../api/testing'
import { signInForTest } from '../../test/render'
import { fail, failFields, json, mockServer, type Reply } from '../../test/server'
import { API } from './testing'
import { useUploads } from './useUploads'

const FILES = `POST ${API}/files`

/** A picture to upload. */
function picture(name: string): File {
  return new File(['pixels'], name, { type: 'image/png' })
}

/** An upload endpoint that answers each request only when the test says so. */
function slowUploads() {
  const waiting: Array<(reply: Reply) => void> = []
  const handler = () => new Promise<Reply>((resolve) => waiting.push(resolve))
  /** Answers the oldest request that is still open. */
  const answer = (reply: Reply) => act(async () => waiting.shift()?.(reply))
  return { handler, answer, open: () => waiting.length }
}

beforeEach(() => {
  signInForTest()
  // The test page cannot make a real address for a picture, so a plain one stands in.
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview')
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue()
})

afterEach(() => vi.restoreAllMocks())

describe('useUploads', () => {
  it('starts with the files the entry has', () => {
    const { result } = renderHook(() => useUploads([fileFixture({ id: 120 })]))
    expect(result.current.items.map((item) => [item.status, item.file?.id])).toEqual([['saved', 120]])
  })

  it('uploads a chosen file and keeps what the server stored', async () => {
    const server = mockServer({ [FILES]: json(fileFixture({ id: 300, name: '300_scan.png', type: 'image/png' })) })
    const { result } = renderHook(() => useUploads([]))
    const chosen = picture('scan.png')
    act(() => result.current.add([chosen]))
    expect(result.current.items[0]).toMatchObject({ name: 'scan.png', pdf: false })
    // The chosen file stays with the item, so it can be looked at before and after the server has it.
    expect(result.current.items[0].source).toBe(chosen)
    await waitFor(() => expect(result.current.items[0].status).toBe('saved'))
    expect(result.current.items[0]).toMatchObject({ name: '300_scan.png', file: { id: 300 } })
    expect(result.current.items[0].source).toBe(chosen)
    const body = server.calls(FILES)[0].body as FormData
    expect((body.get('file') as File).name).toBe('scan.png')
    expect(body.get('ledger_id')).toBeNull()
  })

  it('sends one file at a time, in the order they were chosen', async () => {
    const uploads = slowUploads()
    const server = mockServer({ [FILES]: uploads.handler })
    const { result } = renderHook(() => useUploads([]))
    act(() => result.current.add([picture('a.png'), picture('b.png')]))
    await waitFor(() => expect(result.current.items.map((item) => item.status)).toEqual(['sending', 'waiting']))
    expect(server.calls(FILES)).toHaveLength(1)
    await uploads.answer(json(fileFixture({ id: 301, name: 'a.png' })))
    await waitFor(() => expect(result.current.items.map((item) => item.status)).toEqual(['saved', 'sending']))
    expect(server.calls(FILES)).toHaveLength(2)
    await uploads.answer(json(fileFixture({ id: 302, name: 'b.png' })))
    await waitFor(() => expect(result.current.items.map((item) => item.file?.id)).toEqual([301, 302]))
  })

  it('keeps the server\'s reason when a file is refused, and offers no second try', async () => {
    mockServer({ [FILES]: failFields({ file: 'The file is not a real PNG.' }) })
    const { result } = renderHook(() => useUploads([]))
    act(() => result.current.add([picture('fake.png')]))
    await waitFor(() => expect(result.current.items[0].status).toBe('failed'))
    expect(result.current.items[0]).toMatchObject({ problem: 'The file is not a real PNG.', retryable: false })
  })

  it('refuses a kind of file the server does not take without sending it', async () => {
    const server = mockServer({})
    const { result } = renderHook(() => useUploads([]))
    act(() => result.current.add([new File(['words'], 'notes.txt', { type: 'text/plain' })]))
    await waitFor(() => expect(result.current.items[0].status).toBe('failed'))
    expect(result.current.items[0]).toMatchObject({ problem: 'Only JPEG, PNG, GIF and PDF files can be uploaded.', retryable: false })
    expect(server.requests).toHaveLength(0)
  })

  it('goes on with the next file after one fails', async () => {
    let count = 0
    mockServer({ [FILES]: () => (count++ === 0 ? fail('The server is having a bad day.', 500) : json(fileFixture({ id: 302 }))) })
    const { result } = renderHook(() => useUploads([]))
    act(() => result.current.add([picture('a.png'), picture('b.png')]))
    await waitFor(() => expect(result.current.items.map((item) => item.status)).toEqual(['failed', 'saved']))
    expect(result.current.items[0]).toMatchObject({ problem: 'The server is having a bad day.', retryable: true })
  })

  it('sends a failed file again when asked', async () => {
    let count = 0
    const server = mockServer({ [FILES]: () => (count++ === 0 ? fail('The server is having a bad day.', 500) : json(fileFixture({ id: 303 }))) })
    const { result } = renderHook(() => useUploads([]))
    act(() => result.current.add([picture('a.png')]))
    await waitFor(() => expect(result.current.items[0].status).toBe('failed'))
    act(() => result.current.retry(result.current.items[0].key))
    await waitFor(() => expect(result.current.items[0].status).toBe('saved'))
    expect(server.calls(FILES)).toHaveLength(2)
    expect(result.current.items[0].problem).toBeUndefined()
  })

  it('takes a file off, stops it if it is on its way, and sends the next', async () => {
    const uploads = slowUploads()
    const server = mockServer({ [FILES]: uploads.handler })
    const { result } = renderHook(() => useUploads([fileFixture({ id: 120 })]))
    act(() => result.current.add([picture('a.png'), picture('b.png')]))
    await waitFor(() => expect(result.current.items.map((item) => item.status)).toEqual(['saved', 'sending', 'waiting']))
    act(() => result.current.remove(result.current.items[1].key))
    await waitFor(() => expect(result.current.items.map((item) => [item.name, item.status])).toEqual([['receipt.pdf', 'saved'], ['b.png', 'sending']]))
    expect(server.calls(FILES)).toHaveLength(2)
    // The answer to the file that was taken off changes nothing.
    await uploads.answer(json(fileFixture({ id: 301, name: 'a.png' })))
    expect(result.current.items.map((item) => item.name)).toEqual(['receipt.pdf', 'b.png'])
    act(() => result.current.remove('saved-120'))
    expect(result.current.items.map((item) => item.name)).toEqual(['b.png'])
  })

  it('ignores an empty pick', () => {
    const { result } = renderHook(() => useUploads([]))
    act(() => result.current.add(null))
    act(() => result.current.add([]))
    expect(result.current.items).toEqual([])
  })

  it('shows a picture of a chosen image before the server has one', () => {
    mockServer({ [FILES]: () => new Promise(() => {}) })
    const { result } = renderHook(() => useUploads([]))
    act(() => result.current.add([picture('a.png'), new File(['%PDF'], 'bill.pdf', { type: 'application/pdf' })]))
    expect(result.current.items[0].preview).toBe('blob:preview')
    expect(result.current.items[1]).toMatchObject({ preview: undefined, pdf: true })
  })

  it('lets go of a preview when its file is taken off, and of the rest when the editor closes', () => {
    mockServer({ [FILES]: () => new Promise(() => {}) })
    const { result, unmount } = renderHook(() => useUploads([]))
    act(() => result.current.add([picture('a.png'), picture('b.png')]))
    act(() => result.current.remove(result.current.items[0].key))
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1)
    unmount()
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2)
  })
})
