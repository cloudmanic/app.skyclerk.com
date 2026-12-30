//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fileFixture, rawEntryFixture } from '../../api/testing'
import { OverlayProvider } from '../../design/overlays'
import { signInForTest } from '../../test/render'
import { fail, json, mockServer } from '../../test/server'
import { FilesField } from './FilesField'
import { API } from './testing'
import type { UploadItem } from './uploads'
import type { Uploads } from './useUploads'

/** Draws the field over a pretend list of files. `ledgerId` is the entry being changed, when there is one. */
function renderField(items: UploadItem[] = [], ledgerId?: number) {
  const uploads: Uploads = { items, add: vi.fn(), remove: vi.fn(), retry: vi.fn() }
  const field = render(
    <OverlayProvider>
      <FilesField uploads={uploads} ledgerId={ledgerId} />
    </OverlayProvider>,
  )
  return { ...field, uploads, user: userEvent.setup() }
}

/** Stands in for the tab the browser opens, or for a browser that opens none. */
function stubTab(opens = true) {
  const tab = { opener: {} as unknown, location: { replace: vi.fn() }, close: vi.fn() }
  const open = vi.spyOn(window, 'open').mockReturnValue(opens ? (tab as unknown as Window) : null)
  return { tab, open }
}

/** Gives the test browser an address to hand out for a file, which it cannot make by itself. */
function stubAddresses() {
  return { make: vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:full'), giveBack: vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {}) }
}

afterEach(() => vi.restoreAllMocks())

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

  describe('a look at a file', () => {
    const PHOTO_FILE = new File(['p'], 'lunch.png', { type: 'image/png' })
    const PAPER_FILE = new File(['%PDF'], 'bill.pdf', { type: 'application/pdf' })
    const CHOSEN_PHOTO: UploadItem = { key: 'new-1', name: 'lunch.png', pdf: false, status: 'sending', preview: 'blob:small', source: PHOTO_FILE }
    const CHOSEN_PAPER: UploadItem = { key: 'new-2', name: 'bill.pdf', pdf: true, status: 'saved', source: PAPER_FILE, file: fileFixture({ id: 300, name: 'bill.pdf' }) }
    const STORED_PHOTO = fileFixture({ id: 121, name: 'lunch.jpg', type: 'image/jpeg', url: 'https://cdn.test/121.jpg?sig=old', thumb_600_by_600_url: 'https://cdn.test/121_thumb.jpg?sig=old' })
    const STORED_PAPER = fileFixture({ id: 120, name: 'receipt.pdf', type: 'application/pdf', url: 'https://cdn.test/120.pdf?sig=old' })
    const OLD_PHOTO: UploadItem = { key: 'saved-121', name: 'lunch.jpg', pdf: false, status: 'saved', file: STORED_PHOTO }
    const OLD_PAPER: UploadItem = { key: 'saved-120', name: 'receipt.pdf', pdf: true, status: 'saved', file: STORED_PAPER }
    /** The entry as the server sends it a moment later, with new links. */
    const FRESH = rawEntryFixture({
      files: [
        { ...STORED_PAPER, url: 'https://cdn.test/120.pdf?sig=new' },
        { ...STORED_PHOTO, url: 'https://cdn.test/121.jpg?sig=new' },
      ],
    })

    it('shows a chosen picture full size from the browser, even while it is still uploading', async () => {
      const { make } = stubAddresses()
      const { open } = stubTab()
      const { user } = renderField([CHOSEN_PHOTO])
      await user.click(screen.getByRole('button', { name: 'Open lunch.png' }))
      const viewer = screen.getByTestId('file-viewer')
      expect(within(viewer).getByRole('img', { name: 'lunch.png' })).toHaveAttribute('src', 'blob:full')
      expect(make).toHaveBeenCalledWith(PHOTO_FILE)
      expect(open).not.toHaveBeenCalled()
      // A chosen picture stays in the viewer.
      expect(screen.queryByTestId('file-viewer-link')).not.toBeInTheDocument()
      await user.click(screen.getByTestId('file-viewer-close'))
      expect(screen.queryByTestId('file-viewer')).not.toBeInTheDocument()
    })

    it('opens a chosen PDF in a new tab, as a PDF, without asking the server', async () => {
      const { make } = stubAddresses()
      const { tab, open } = stubTab()
      const { user } = renderField([CHOSEN_PAPER], 9)
      await user.click(screen.getByRole('button', { name: 'Open bill.pdf' }))
      expect(open).toHaveBeenCalledWith('blob:full', '_blank')
      expect(tab.opener).toBeNull()
      const sent = make.mock.calls[0][0] as Blob
      expect(sent.type).toBe('application/pdf')
      expect(screen.queryByTestId('file-viewer')).not.toBeInTheDocument()
    })

    it('offers a chosen PDF as a button when the browser opens no tab', async () => {
      stubAddresses()
      stubTab(false)
      const { user } = renderField([CHOSEN_PAPER])
      await user.click(screen.getByTestId('upload-open'))
      expect(screen.getByTestId('file-viewer')).toHaveTextContent('Your browser kept the file from opening by itself.')
      expect(screen.getByTestId('file-viewer-link')).toHaveAttribute('href', 'blob:full')
    })

    it('offers no look at a picture the browser cannot draw, or at a file that is neither a picture nor a PDF', () => {
      const text: UploadItem = { key: 'new-3', name: 'notes.txt', pdf: false, status: 'failed', problem: 'No.', retryable: false, source: new File(['n'], 'notes.txt', { type: 'text/plain' }) }
      renderField([CHOSEN_PHOTO, text])
      expect(screen.getAllByTestId('upload-open')).toHaveLength(1)
      fireEvent.error(screen.getAllByTestId('upload')[0].querySelector('img') as HTMLImageElement)
      expect(screen.queryByTestId('upload-open')).not.toBeInTheDocument()
    })

    it('shows a picture the entry already has, with a link fetched at the click', async () => {
      signInForTest()
      const server = mockServer({ [`GET ${API}/ledger/9`]: json(FRESH) })
      const { user } = renderField([OLD_PHOTO], 9)
      await user.click(screen.getByRole('button', { name: 'Open lunch.jpg' }))
      const viewer = await screen.findByTestId('file-viewer')
      expect(within(viewer).getByRole('img', { name: 'lunch.jpg' })).toHaveAttribute('src', 'https://cdn.test/121.jpg?sig=new')
      expect(screen.getByTestId('file-viewer-link')).toHaveAttribute('href', 'https://cdn.test/121.jpg?sig=new')
      expect(server.calls(`GET ${API}/ledger/9`)).toHaveLength(1)
      await user.click(screen.getByTestId('file-viewer-close'))
      expect(screen.queryByTestId('file-viewer')).not.toBeInTheDocument()
    })

    it('opens a PDF the entry already has in a new tab, pointed at a fresh link', async () => {
      signInForTest()
      mockServer({ [`GET ${API}/ledger/9`]: json(FRESH) })
      const { tab, open } = stubTab()
      const { user } = renderField([OLD_PAPER], 9)
      await user.click(screen.getByRole('button', { name: 'Open receipt.pdf' }))
      expect(open).toHaveBeenCalledWith('about:blank', '_blank')
      await waitFor(() => expect(tab.location.replace).toHaveBeenCalledWith('https://cdn.test/120.pdf?sig=new'))
    })

    it('says why when a file the entry already has does not open', async () => {
      signInForTest()
      mockServer({ [`GET ${API}/ledger/9`]: fail('Ledger entry not found.', 404) })
      const { user } = renderField([OLD_PHOTO], 9)
      await user.click(screen.getByTestId('upload-open'))
      expect(await screen.findByTestId('dialog-title')).toHaveTextContent('The file did not open')
      expect(screen.queryByTestId('file-viewer')).not.toBeInTheDocument()
    })

    it('offers no look at a stored file when there is no entry to ask the server about', () => {
      renderField([OLD_PHOTO, OLD_PAPER])
      expect(screen.queryByTestId('upload-open')).not.toBeInTheDocument()
    })

    it('still takes a file off when it can be opened', async () => {
      const { user, uploads } = renderField([CHOSEN_PHOTO])
      await user.click(screen.getByRole('button', { name: 'Remove lunch.png' }))
      expect(uploads.remove).toHaveBeenCalledWith('new-1')
      expect(screen.queryByTestId('file-viewer')).not.toBeInTheDocument()
    })
  })
})
