//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderApiHook } from '../../api/testing'
import { fail, failFields, json, mockServer, type Reply } from '../../test/server'
import { pendingReceipt, receiptFile, testFile } from './testing'
import type { UploadTally } from './uploads'
import { useReceiptUploads } from './useReceiptUploads'

const FILES = 'POST /api/v3/1/files'
const ADD = 'POST /api/v3/1/snapclerk/add-by-file-id'

/** A server that stores every file under a new id and makes a receipt from it. */
function goodServer() {
  let nextId = 120
  return mockServer({
    [FILES]: () => json(receiptFile(nextId++)),
    [ADD]: (request) => json(pendingReceipt(1, { file_id: (request.body as { file_id: number }).file_id })),
  })
}

/** Starts the hook with files already chosen. */
function withFiles(...files: File[]) {
  const hook = renderApiHook(() => useReceiptUploads())
  act(() => {
    hook.result.current.add(files)
  })
  return hook
}

/** An answer a test gives when it is ready, to hold a request open. */
function held() {
  let release: (reply: Reply) => void = () => {}
  const reply = new Promise<Reply>((resolve) => (release = resolve))
  return { reply, release: (value: Reply) => release(value) }
}

describe('useReceiptUploads', () => {
  it('starts with nothing chosen', () => {
    const { result } = renderApiHook(() => useReceiptUploads())
    expect(result.current.items).toEqual([])
    expect(result.current.phase).toBe('empty')
    expect(result.current.tally).toEqual({ total: 0, ready: 0, busy: 0, done: 0, failed: 0 })
  })

  it('takes files that can be sent and returns the ones that cannot, each with its reason', () => {
    const { result } = renderApiHook(() => useReceiptUploads())
    const big = testFile('huge.png', 'image/png')
    Object.defineProperty(big, 'size', { value: 51 * 1024 * 1024 })
    let refused: ReturnType<typeof result.current.add> = []
    act(() => {
      refused = result.current.add([testFile('a.png', 'image/png'), testFile('notes.txt', 'text/plain'), big, testFile('b.pdf', 'application/pdf')])
    })
    expect(result.current.items.map((item) => [item.key, item.file.name, item.status])).toEqual([
      [1, 'a.png', 'ready'],
      [2, 'b.pdf', 'ready'],
    ])
    expect(refused.map((file) => file.name)).toEqual(['notes.txt', 'huge.png'])
    expect(refused[0].reason).toMatch(/JPEG, PNG, GIF and PDF/)
    expect(refused[1].reason).toMatch(/50 MB/)
    expect(result.current.phase).toBe('choosing')
  })

  it('refuses a file that is already in the list', () => {
    const file = testFile('a.png', 'image/png')
    const { result } = withFiles(file)
    let refused: ReturnType<typeof result.current.add> = []
    act(() => {
      refused = result.current.add([file])
    })
    expect(result.current.items).toHaveLength(1)
    expect(refused).toEqual([{ name: 'a.png', reason: 'It is already in the list.' }])
  })

  it('takes a waiting file off the list', () => {
    const { result } = withFiles(testFile('a.png', 'image/png'), testFile('b.png', 'image/png'))
    act(() => result.current.remove(1))
    expect(result.current.items.map((item) => item.file.name)).toEqual(['b.png'])
  })

  it('sends a file in two calls: the file, then the receipt made from it', async () => {
    const server = goodServer()
    const file = testFile('a.png', 'image/png')
    const { result } = withFiles(file)
    let tally: UploadTally | undefined
    await act(async () => {
      tally = await result.current.send({ contact: 'Bluebird Coffee', category: 'Meals', labels: ['Client A', 'Travel'], note: 'Lunch' })
    })
    expect(tally).toEqual({ total: 1, ready: 0, busy: 0, done: 1, failed: 0 })
    expect(result.current.items[0]).toMatchObject({ status: 'done', fileId: 120, error: null })
    expect(result.current.phase).toBe('settled')
    expect(server.requests.map((request) => `${request.method} ${request.path}`)).toEqual([FILES, ADD])
    expect((server.calls(FILES)[0].body as FormData).get('file')).toBe(file)
    expect(server.calls(ADD)[0].body).toEqual({ file_id: 120, contact: 'Bluebird Coffee', category: 'Meals', labels: 'Client A,Travel', note: 'Lunch' })
  })

  it('shows each step while a file is on its way', async () => {
    const upload = held()
    const add = held()
    mockServer({ [FILES]: () => upload.reply, [ADD]: () => add.reply })
    const { result } = withFiles(testFile('a.png', 'image/png'))
    let sent: Promise<UploadTally> | undefined
    act(() => {
      sent = result.current.send({})
    })
    await waitFor(() => expect(result.current.items[0].status).toBe('uploading'))
    expect(result.current.phase).toBe('sending')
    await act(async () => upload.release(json(receiptFile(120))))
    await waitFor(() => expect(result.current.items[0].status).toBe('filing'))
    await act(async () => {
      add.release(json(pendingReceipt(1)))
      await sent
    })
    expect(result.current.items[0].status).toBe('done')
  })

  it('keeps a file that failed to upload, with the server\'s reason, and uploads it again on retry', async () => {
    const server = mockServer({ [FILES]: failFields({ file: 'The file type is not allowed.' }), [ADD]: json(pendingReceipt(1)) })
    const { result } = withFiles(testFile('a.png', 'image/png'))
    await act(async () => {
      expect(await result.current.send({})).toMatchObject({ done: 0, failed: 1 })
    })
    expect(result.current.items[0]).toMatchObject({ status: 'failed', error: 'The file type is not allowed.', fileId: null })
    expect(server.calls(ADD)).toHaveLength(0)

    server.on({ [FILES]: json(receiptFile(120)) })
    await act(async () => {
      expect(await result.current.retry(1, {})).toMatchObject({ done: 1, failed: 0 })
    })
    expect(server.calls(FILES)).toHaveLength(2)
    expect(server.calls(ADD)).toHaveLength(1)
    expect(result.current.items[0]).toMatchObject({ status: 'done', error: null })
  })

  it('does not store the file twice when only the receipt could not be made', async () => {
    const server = mockServer({ [FILES]: json(receiptFile(120)), [ADD]: fail('Snapclerk not found.') })
    const { result } = withFiles(testFile('a.png', 'image/png'))
    await act(async () => {
      await result.current.send({ note: 'Lunch' })
    })
    expect(result.current.items[0]).toMatchObject({ status: 'failed', error: 'Snapclerk not found.', fileId: 120 })

    server.on({ [ADD]: json(pendingReceipt(1)) })
    await act(async () => {
      await result.current.retry(1, { note: 'Lunch' })
    })
    expect(server.calls(FILES)).toHaveLength(1)
    expect(server.calls(ADD)).toHaveLength(2)
    expect(server.calls(ADD)[1].body).toEqual({ file_id: 120, note: 'Lunch' })
    expect(result.current.items[0].status).toBe('done')
  })

  it('says so in plain words when the connection is gone', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    const { result } = withFiles(testFile('a.png', 'image/png'))
    await act(async () => {
      await result.current.send({})
    })
    expect(result.current.items[0].status).toBe('failed')
    expect(result.current.items[0].error).toMatch(/\w+/)
  })

  it('sends several files, and one failing does not stop the others', async () => {
    let nextId = 120
    const server = mockServer({
      [FILES]: (request) => ((request.body as FormData).get('file') as File).name === 'b.png' ? fail('That one is broken.', 500) : json(receiptFile(nextId++)),
      [ADD]: json(pendingReceipt(1)),
    })
    const { result } = withFiles(testFile('a.png', 'image/png'), testFile('b.png', 'image/png'), testFile('c.pdf', 'application/pdf'))
    await act(async () => {
      expect(await result.current.send({})).toEqual({ total: 3, ready: 0, busy: 0, done: 2, failed: 1 })
    })
    expect(result.current.items.map((item) => item.status)).toEqual(['done', 'failed', 'done'])
    expect(server.calls(ADD)).toHaveLength(2)
  })

  it('sends only what is still waiting when asked again', async () => {
    const server = goodServer()
    const { result } = withFiles(testFile('a.png', 'image/png'))
    await act(async () => {
      await result.current.send({})
    })
    act(() => {
      result.current.add([testFile('b.png', 'image/png')])
    })
    await act(async () => {
      expect(await result.current.send({})).toMatchObject({ total: 2, done: 2 })
    })
    expect(server.calls(FILES)).toHaveLength(2)
    expect(server.calls(ADD)).toHaveLength(2)
  })

  it('has no more than three files on their way at once', async () => {
    let flying = 0
    let most = 0
    let nextId = 120
    mockServer({
      [FILES]: async () => {
        flying += 1
        most = Math.max(most, flying)
        await new Promise((resolve) => setTimeout(resolve, 5))
        flying -= 1
        return json(receiptFile(nextId++))
      },
      [ADD]: json(pendingReceipt(1)),
    })
    const { result } = withFiles(...Array.from({ length: 7 }, (_, index) => testFile(`r${index}.png`, 'image/png')))
    await act(async () => {
      expect(await result.current.send({})).toMatchObject({ total: 7, done: 7 })
    })
    expect(most).toBe(3)
  })

  it('does not send a file twice when asked twice at once', async () => {
    const server = goodServer()
    const { result } = withFiles(testFile('a.png', 'image/png'))
    await act(async () => {
      await Promise.all([result.current.send({}), result.current.send({})])
    })
    expect(server.calls(FILES)).toHaveLength(1)
    expect(server.calls(ADD)).toHaveLength(1)
  })

  it('cannot take a file off while it is on its way', async () => {
    const upload = held()
    mockServer({ [FILES]: () => upload.reply, [ADD]: json(pendingReceipt(1)) })
    const { result } = withFiles(testFile('a.png', 'image/png'))
    let sent: Promise<UploadTally> | undefined
    act(() => {
      sent = result.current.send({})
    })
    await waitFor(() => expect(result.current.items[0].status).toBe('uploading'))
    act(() => result.current.remove(1))
    expect(result.current.items).toHaveLength(1)
    await act(async () => {
      upload.release(json(receiptFile(120)))
      await sent
    })
  })

  it('gives up on an upload when told to stop, and makes no receipt from it', async () => {
    const upload = held()
    const server = mockServer({ [FILES]: () => upload.reply, [ADD]: json(pendingReceipt(1)) })
    const { result } = withFiles(testFile('a.png', 'image/png'))
    let sent: Promise<UploadTally> | undefined
    act(() => {
      sent = result.current.send({})
    })
    await waitFor(() => expect(server.calls(FILES)).toHaveLength(1))
    act(() => result.current.stop())
    const signal = vi.mocked(fetch).mock.calls[0][1]?.signal
    expect(signal?.aborted).toBe(true)
    await act(async () => {
      upload.release(json(receiptFile(120)))
      await sent
    })
    expect(server.calls(ADD)).toHaveLength(0)
  })

  it('refreshes the lists when a receipt is made after the stop', async () => {
    const add = held()
    const server = mockServer({ [FILES]: json(receiptFile(120)), [ADD]: () => add.reply })
    const { result, client } = withFiles(testFile('a.png', 'image/png'))
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    let sent: Promise<UploadTally> | undefined
    act(() => {
      sent = result.current.send({})
    })
    await waitFor(() => expect(server.calls(ADD)).toHaveLength(1))
    act(() => result.current.stop())
    expect(invalidate).not.toHaveBeenCalled()
    await act(async () => {
      add.release(json(pendingReceipt(1)))
      await sent
    })
    // The receipt exists on the server, so the list must come to show it.
    expect(invalidate).toHaveBeenCalledOnce()
  })

  it('stops by itself when it leaves the screen', async () => {
    const upload = held()
    const server = mockServer({ [FILES]: () => upload.reply, [ADD]: json(pendingReceipt(1)) })
    const { result, unmount } = withFiles(testFile('a.png', 'image/png'))
    act(() => {
      void result.current.send({})
    })
    await waitFor(() => expect(server.calls(FILES)).toHaveLength(1))
    unmount()
    expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(true)
  })
})
