//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { fileFixture } from '../../api/testing'
import { FilesField } from './FilesField'
import type { UploadItem } from './uploads'
import type { Uploads } from './useUploads'

/** Draws the field over a pretend list of files. */
function renderField(items: UploadItem[] = []) {
  const uploads: Uploads = { items, add: vi.fn(), remove: vi.fn(), retry: vi.fn() }
  return { ...render(<FilesField uploads={uploads} />), uploads, user: userEvent.setup() }
}

const SAVED: UploadItem = { key: 'saved-120', name: 'receipt.pdf', pdf: true, status: 'saved', file: fileFixture() }
const WAITING: UploadItem = { key: 'new-1', name: 'a.png', pdf: false, status: 'waiting', preview: 'blob:a' }
const SENDING: UploadItem = { key: 'new-2', name: 'b.png', pdf: false, status: 'sending', preview: 'blob:b' }
const REFUSED: UploadItem = { key: 'new-3', name: 'notes.txt', pdf: false, status: 'failed', problem: 'Only JPEG, PNG, GIF and PDF files can be uploaded.', retryable: false }
const DROPPED: UploadItem = { key: 'new-4', name: 'c.png', pdf: false, status: 'failed', problem: 'We could not reach Skyclerk.', retryable: true }

describe('FilesField', () => {
  it('names the section and what it takes', () => {
    renderField()
    expect(screen.getByRole('heading', { name: 'Receipts & files' })).toBeInTheDocument()
    expect(screen.getByText('Pictures and PDFs')).toBeInTheDocument()
    expect(screen.queryByTestId('upload')).not.toBeInTheDocument()
  })

  it('takes several files from the file button', async () => {
    const { user, uploads } = renderField()
    const input = screen.getByTestId('files-input') as HTMLInputElement
    expect(input).toHaveAttribute('multiple')
    expect(input).toHaveAttribute('accept', 'image/*,application/pdf')
    const files = [new File(['a'], 'a.png', { type: 'image/png' }), new File(['b'], 'b.pdf', { type: 'application/pdf' })]
    await user.upload(input, files)
    expect(uploads.add).toHaveBeenCalledTimes(1)
    expect([...(vi.mocked(uploads.add).mock.calls[0][0] as FileList)]).toHaveLength(2)
  })

  it('opens the file dialog from its button', async () => {
    const { user } = renderField()
    const click = vi.spyOn(screen.getByTestId('files-input') as HTMLInputElement, 'click')
    await user.click(screen.getByTestId('files-choose'))
    expect(click).toHaveBeenCalled()
  })

  it('offers the camera of a phone', async () => {
    const { user, uploads } = renderField()
    const input = screen.getByTestId('files-camera-input') as HTMLInputElement
    expect(input).toHaveAttribute('capture', 'environment')
    expect(input).toHaveAttribute('accept', 'image/*,application/pdf')
    const click = vi.spyOn(input, 'click')
    fireEvent.click(screen.getByTestId('files-camera'))
    expect(click).toHaveBeenCalled()
    await user.upload(input, new File(['a'], 'photo.jpg', { type: 'image/jpeg' }))
    expect(uploads.add).toHaveBeenCalledTimes(1)
  })

  it('takes files that are dropped on it', () => {
    const { uploads } = renderField()
    const field = screen.getByTestId('files-field')
    const files = [new File(['a'], 'a.png', { type: 'image/png' })]
    fireEvent.dragOver(field, { dataTransfer: { types: ['Files'], files } })
    expect(field).toHaveClass('border-pen')
    fireEvent.drop(field, { dataTransfer: { types: ['Files'], files } })
    expect(uploads.add).toHaveBeenCalledWith(files)
    expect(field).not.toHaveClass('border-pen')
  })

  it('leaves dragged text alone', () => {
    const { uploads } = renderField()
    const field = screen.getByTestId('files-field')
    fireEvent.dragOver(field, { dataTransfer: { types: ['text/plain'], files: [] } })
    expect(field).not.toHaveClass('border-pen')
    fireEvent.drop(field, { dataTransfer: { types: ['text/plain'], files: [] } })
    expect(uploads.add).not.toHaveBeenCalled()
  })

  it('shows how each file is doing', () => {
    renderField([SAVED, WAITING, SENDING, REFUSED])
    const tiles = screen.getAllByTestId('upload')
    expect(tiles.map((tile) => tile.getAttribute('data-status'))).toEqual(['saved', 'waiting', 'sending', 'failed'])
    expect(tiles[0]).toHaveTextContent('receipt.pdf')
    expect(tiles[0]).toHaveTextContent('PDF')
    expect(tiles[1]).toHaveTextContent('Waiting')
    expect(within(tiles[2]).getByRole('status', { name: 'Uploading b.png' })).toBeInTheDocument()
    expect(tiles[3]).toHaveTextContent('Not added')
    expect(within(tiles[3]).getByRole('alert')).toHaveTextContent('Only JPEG, PNG, GIF and PDF files can be uploaded.')
  })

  it('shows the picture of a file, and a sheet of paper where there is none', () => {
    renderField([WAITING, REFUSED])
    const tiles = screen.getAllByTestId('upload')
    expect(tiles[0].querySelector('img')).toHaveAttribute('src', 'blob:a')
    expect(tiles[1].querySelector('img')).toBeNull()
  })

  it('offers another try only where one can help', async () => {
    const { user, uploads } = renderField([REFUSED, DROPPED])
    const tiles = screen.getAllByTestId('upload')
    expect(within(tiles[0]).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    await user.click(within(tiles[1]).getByRole('button', { name: 'Try again' }))
    expect(uploads.retry).toHaveBeenCalledWith('new-4')
  })

  it('takes any file off, whatever its state', async () => {
    const { user, uploads } = renderField([SAVED, SENDING, REFUSED])
    await user.click(screen.getByRole('button', { name: 'Remove receipt.pdf' }))
    await user.click(screen.getByRole('button', { name: 'Remove b.png' }))
    await user.click(screen.getByRole('button', { name: 'Remove notes.txt' }))
    expect(vi.mocked(uploads.remove).mock.calls).toEqual([['saved-120'], ['new-2'], ['new-3']])
  })
})
