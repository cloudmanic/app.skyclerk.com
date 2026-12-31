//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { afterEach, describe, expect, it, vi } from 'vitest'
import { fileFixture } from '../../api/testing'
import { acceptedFile, failedItems, isPdf, isPicture, isSending, pickedFiles, savedItems, storedFiles, uploadsReducer, type UploadItem } from './uploads'

/** A file on its way, for the reducer. */
function waiting(key: string, name = `${key}.png`): UploadItem {
  return { key, name, pdf: false, status: 'waiting' }
}

afterEach(() => vi.unstubAllGlobals())

describe('isPicture', () => {
  it('knows a picture by its kind or its name', () => {
    expect(isPicture({ name: 'a', type: 'image/png' })).toBe(true)
    expect(isPicture({ name: 'scan.JPEG', type: '' })).toBe(true)
    expect(isPicture({ name: 'receipt.pdf', type: 'application/pdf' })).toBe(false)
    expect(isPicture({ name: 'notes.txt', type: 'text/plain' })).toBe(false)
  })
})

describe('uploadsReducer', () => {
  const saved = savedItems([fileFixture({ id: 120, name: 'receipt.pdf' }), fileFixture({ id: 121, name: 'photo.JPG', type: 'image/jpeg' })])

  it('starts with the files the entry has, and knows a PDF', () => {
    expect(saved.map((item) => [item.key, item.status, item.pdf, item.file?.id])).toEqual([
      ['saved-120', 'saved', true, 120],
      ['saved-121', 'saved', false, 121],
    ])
  })

  it('adds new files after the ones that are there', () => {
    expect(uploadsReducer(saved, { type: 'add', items: [waiting('a'), waiting('b')] }).map((item) => item.key)).toEqual(['saved-120', 'saved-121', 'a', 'b'])
  })

  it('walks a file from waiting to saved', () => {
    let items = uploadsReducer([], { type: 'add', items: [waiting('a', 'scan.png')] })
    items = uploadsReducer(items, { type: 'sending', key: 'a' })
    expect(items[0].status).toBe('sending')
    items = uploadsReducer(items, { type: 'saved', key: 'a', file: fileFixture({ id: 300, name: '300_scan.png' }) })
    expect(items[0]).toMatchObject({ status: 'saved', name: '300_scan.png', file: { id: 300 } })
    expect(storedFiles(items).map((file) => file.id)).toEqual([300])
  })

  it('keeps the reason a file failed and lets it wait again', () => {
    let items = uploadsReducer([waiting('a')], { type: 'failed', key: 'a', problem: 'Too big.', retryable: false })
    expect(items[0]).toMatchObject({ status: 'failed', problem: 'Too big.', retryable: false })
    expect(failedItems(items)).toHaveLength(1)
    items = uploadsReducer(items, { type: 'retry', key: 'a' })
    expect(items[0]).toMatchObject({ status: 'waiting', problem: undefined })
    expect(failedItems(items)).toHaveLength(0)
  })

  it('takes a file off the list', () => {
    expect(uploadsReducer(saved, { type: 'remove', key: 'saved-120' }).map((item) => item.key)).toEqual(['saved-121'])
  })

  it('ignores news about a file that was taken off in the meantime', () => {
    const items = [waiting('a')]
    expect(uploadsReducer(items, { type: 'saved', key: 'gone', file: fileFixture() })).toEqual(items)
    expect(uploadsReducer(items, { type: 'failed', key: 'gone', problem: 'x', retryable: true })).toEqual(items)
  })

  it('attaches only what the server has', () => {
    const items: UploadItem[] = [...saved, waiting('a'), { ...waiting('b'), status: 'sending' }, { ...waiting('c'), status: 'failed', problem: 'x' }]
    expect(storedFiles(items).map((file) => file.id)).toEqual([120, 121])
    expect(isSending(items)).toBe(true)
    expect(isSending(saved)).toBe(false)
    expect(isSending([{ ...waiting('c'), status: 'failed' }])).toBe(false)
  })
})

describe('files from a pick or a drop', () => {
  it('knows a PDF by its kind or its name', () => {
    expect(isPdf({ name: 'x', type: 'application/pdf' })).toBe(true)
    expect(isPdf({ name: 'Scan.PDF', type: '' })).toBe(true)
    expect(isPdf({ name: 'pdf.png', type: 'image/png' })).toBe(false)
  })

  it('leaves out a dropped folder and takes nothing from nothing', () => {
    const folder = new File([], 'Receipts', { type: '' })
    const picture = new File(['abc'], 'a.png', { type: 'image/png' })
    expect(pickedFiles([folder, picture])).toEqual([picture])
    expect(pickedFiles(null)).toEqual([])
  })

  it('keeps an empty file that names its kind, so the user is told why it cannot be added', () => {
    const empty = new File([], 'empty.pdf', { type: 'application/pdf' })
    expect(pickedFiles([empty])).toEqual([empty])
  })
})

describe('acceptedFile', () => {
  it('returns a file the server takes as it is', async () => {
    const picture = new File(['abc'], 'a.png', { type: 'image/png' })
    expect(await acceptedFile(picture)).toBe(picture)
    const paper = new File(['abc'], 'a.pdf', { type: 'application/pdf' })
    expect(await acceptedFile(paper)).toBe(paper)
  })

  it('returns a file that is no picture as it is, for the upload to refuse', async () => {
    const text = new File(['abc'], 'a.txt', { type: 'text/plain' })
    expect(await acceptedFile(text)).toBe(text)
  })

  it('returns the picture as it is where the browser cannot read pictures', async () => {
    vi.stubGlobal('createImageBitmap', undefined)
    const picture = new File(['abc'], 'a.webp', { type: 'image/webp' })
    expect(await acceptedFile(picture)).toBe(picture)
  })

  it('returns the picture as it is when it cannot be read', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('not a picture')))
    const picture = new File(['abc'], 'a.heic', { type: 'image/heic' })
    expect(await acceptedFile(picture)).toBe(picture)
  })

  it('turns a picture of another kind into a JPEG', async () => {
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 40, height: 30, close }))
    const drawImage = vi.fn()
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage }), toBlob: (done: (blob: Blob) => void) => done(new Blob(['jpeg'], { type: 'image/jpeg' })) }
    const createElement = vi.spyOn(document, 'createElement').mockReturnValue(canvas as unknown as HTMLCanvasElement)
    const made = await acceptedFile(new File(['abc'], 'holiday.photo.webp', { type: 'image/webp' }))
    createElement.mockRestore()
    expect(made.name).toBe('holiday.photo.jpeg')
    expect(made.type).toBe('image/jpeg')
    expect([canvas.width, canvas.height]).toEqual([40, 30])
    expect(drawImage).toHaveBeenCalled()
    expect(close).toHaveBeenCalled()
  })
})
