//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { track } from '../lib/analytics'
import { signInForTest } from '../test/render'
import { fail, failFields, json, mockServer } from '../test/server'
import { freshLedgerFile, MAX_UPLOAD_BYTES, UPLOAD_ACCEPT, uploadFile, uploadProblem } from './files'
import { fileFixture, rawEntryFixture } from './testing'

vi.mock('../lib/analytics', () => ({ identify: vi.fn(), resetAnalytics: vi.fn(), track: vi.fn() }))

/** Makes a file of a kind, and can pretend it is any size without holding that many bytes. */
function makeFile(name: string, type: string, size?: number): File {
  const file = new File(['receipt'], name, { type })
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size })
  return file
}

beforeEach(() => {
  vi.mocked(track).mockClear()
  signInForTest()
})

describe('uploadProblem', () => {
  it.each([
    ['receipt.jpg', 'image/jpeg'],
    ['receipt.png', 'image/png'],
    ['receipt.gif', 'image/gif'],
    ['receipt.pdf', 'application/pdf'],
    ['RECEIPT.PDF', 'APPLICATION/PDF'],
  ])('takes %s', (name, type) => {
    expect(uploadProblem(makeFile(name, type))).toBeNull()
  })

  it.each([
    ['notes.txt', 'text/plain'],
    ['photo.heic', 'image/heic'],
    ['sheet.pdf', 'text/csv'],
  ])('refuses %s', (name, type) => {
    expect(uploadProblem(makeFile(name, type))).toBe('Only JPEG, PNG, GIF and PDF files can be uploaded.')
  })

  it('goes by the ending of the name when the browser does not know the kind', () => {
    expect(uploadProblem(makeFile('scan.JPEG', ''))).toBeNull()
    expect(uploadProblem(makeFile('scan.docx', ''))).toBe('Only JPEG, PNG, GIF and PDF files can be uploaded.')
  })

  it('refuses an empty file', () => {
    expect(uploadProblem(makeFile('receipt.pdf', 'application/pdf', 0))).toBe('This file is empty.')
  })

  it('takes a file of exactly 50 MB and refuses one byte more', () => {
    expect(uploadProblem(makeFile('receipt.pdf', 'application/pdf', MAX_UPLOAD_BYTES))).toBeNull()
    expect(uploadProblem(makeFile('receipt.pdf', 'application/pdf', MAX_UPLOAD_BYTES + 1))).toBe('This file is larger than 50 MB. Please choose a smaller one.')
  })

  it('lists the kinds for a file input', () => {
    expect(UPLOAD_ACCEPT).toBe('image/jpeg,image/png,image/gif,application/pdf')
  })
})

describe('uploadFile', () => {
  it('posts the file as a form, in the field the server reads, and returns it as stored', async () => {
    const server = mockServer({ 'POST /api/v3/1/files': { status: 201, body: fileFixture() } })
    const file = makeFile('receipt.pdf', 'application/pdf')
    const stored = await uploadFile(file)
    expect(server.requests).toHaveLength(1)
    const form = server.requests[0].body as FormData
    expect(form).toBeInstanceOf(FormData)
    expect([...form.keys()]).toEqual(['file'])
    expect((form.get('file') as File).name).toBe('receipt.pdf')
    // The browser has to write the form's own content type, with its boundary.
    expect(server.requests[0].headers['Content-Type']).toBeUndefined()
    expect(server.requests[0].headers.Authorization).toBe('Bearer test-token')
    expect(stored).toEqual(fileFixture())
  })

  it('records the upload', async () => {
    mockServer({ 'POST /api/v3/1/files': { status: 201, body: fileFixture() } })
    await uploadFile(makeFile('receipt.png', 'image/png'))
    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenCalledWith('file-upload')
  })

  it('names the entry the file belongs to, when there is one', async () => {
    const server = mockServer({ 'POST /api/v3/1/files': { status: 201, body: fileFixture() } })
    await uploadFile(makeFile('receipt.png', 'image/png'), { ledgerId: 912 })
    const form = server.requests[0].body as FormData
    expect(form.get('ledger_id')).toBe('912')
    expect(form.has('file')).toBe(true)
  })

  it('refuses a file that is too big before anything is sent', async () => {
    const server = mockServer()
    const problem = 'This file is larger than 50 MB. Please choose a smaller one.'
    await expect(uploadFile(makeFile('scan.pdf', 'application/pdf', MAX_UPLOAD_BYTES + 1))).rejects.toMatchObject({ status: 400, message: problem, fields: { file: problem } })
    expect(server.requests).toHaveLength(0)
    expect(track).not.toHaveBeenCalled()
  })

  it('refuses a file of the wrong kind before anything is sent', async () => {
    const server = mockServer()
    await expect(uploadFile(makeFile('notes.txt', 'text/plain'))).rejects.toMatchObject({ fields: { file: 'Only JPEG, PNG, GIF and PDF files can be uploaded.' } })
    expect(server.requests).toHaveLength(0)
  })

  it('throws the server\'s own refusal under the file field and records nothing', async () => {
    mockServer({ 'POST /api/v3/1/files': failFields({ file: 'File type not supported.' }) })
    await expect(uploadFile(makeFile('receipt.pdf', 'application/pdf'))).rejects.toMatchObject({ status: 400, message: 'File type not supported.', fields: { file: 'File type not supported.' } })
    expect(track).not.toHaveBeenCalled()
  })

  it('explains the one refusal the server writes unreadably: an entry it could not find', async () => {
    mockServer({ 'POST /api/v3/1/files': { status: 400, body: new Blob(['{"error":"Ledger entry not found."}{"id":120}'], { type: 'application/json' }) } })
    const message = 'The file was uploaded, but its entry could not be found.'
    await expect(uploadFile(makeFile('receipt.pdf', 'application/pdf'), { ledgerId: 5 })).rejects.toMatchObject({ status: 400, message, fields: { file: message } })
  })

  it('leaves an unreadable refusal alone when no entry was named', async () => {
    mockServer({ 'POST /api/v3/1/files': { status: 400, body: new Blob(['<html>'], { type: 'text/html' }) } })
    await expect(uploadFile(makeFile('receipt.pdf', 'application/pdf'))).rejects.toMatchObject({ status: 400, message: 'Something went wrong. Please try again.' })
  })

  it('passes a readable refusal through when an entry was named', async () => {
    mockServer({ 'POST /api/v3/1/files': fail('Storage is unavailable.', 500) })
    await expect(uploadFile(makeFile('receipt.pdf', 'application/pdf'), { ledgerId: 912 })).rejects.toMatchObject({ status: 500, message: 'Storage is unavailable.' })
  })

  it('can be stopped part way', async () => {
    mockServer({
      'POST /api/v3/1/files': () => {
        throw new DOMException('The upload was stopped.', 'AbortError')
      },
    })
    const stop = new AbortController()
    await expect(uploadFile(makeFile('receipt.pdf', 'application/pdf'), { signal: stop.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('freshLedgerFile', () => {
  it('reads the entry again and returns the file with its new links', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger/912': json(rawEntryFixture({ files: [fileFixture({ id: 119 }), fileFixture({ url: 'https://cdn.test/120_receipt.pdf?sig=2' })] })) })
    const file = await freshLedgerFile(912, 120)
    expect(server.requests).toHaveLength(1)
    expect(file.url).toBe('https://cdn.test/120_receipt.pdf?sig=2')
  })

  it('says so when the file is no longer on the entry', async () => {
    mockServer({ 'GET /api/v3/1/ledger/912': json(rawEntryFixture({ files: null })) })
    await expect(freshLedgerFile(912, 120)).rejects.toMatchObject({ status: 404, message: 'This file is no longer attached to the entry.' })
  })

  it('throws what the server said when the entry is gone', async () => {
    mockServer({ 'GET /api/v3/1/ledger/912': fail('Ledger entry not found.') })
    await expect(freshLedgerFile(912, 120)).rejects.toMatchObject({ message: 'Ledger entry not found.' })
  })
})
