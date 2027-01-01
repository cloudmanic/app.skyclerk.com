//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../../test/render'
import { fail, failFields, json, mockServer, page, type Handler, type Reply } from '../../test/server'
import { detailsToSend, SnapReceiptSheet } from './SnapReceiptSheet'
import { pendingReceipt, receiptFile, stubMedia, testFile } from './testing'
import { TOUCH } from '../../lib/useMedia'

const FILES = 'POST /api/v3/1/files'
const ADD = 'POST /api/v3/1/snapclerk/add-by-file-id'

/** Stands in for the server. By default every file is stored under a new id and becomes a receipt. */
function serve(routes: Record<string, Handler> = {}) {
  let nextId = 120
  return mockServer({
    [FILES]: () => json(receiptFile(nextId++)),
    [ADD]: json(pendingReceipt(1)),
    'GET /api/v3/1/categories': page([{ id: 1, account_id: 1, name: 'Meals', type: '1', count: 4 }]),
    'GET /api/v3/1/labels': page([{ id: 4, account_id: 1, name: 'Client A', count: 1 }]),
    ...routes,
  })
}

/** Opens the sheet over the ledger, as the app's frame does. */
function open() {
  const onClose = vi.fn()
  const view = renderScreen(<SnapReceiptSheet onClose={onClose} />, { route: '/ledger' })
  const invalidate = vi.spyOn(view.client, 'invalidateQueries')
  return { ...view, onClose, invalidate }
}

/** Puts files in through the file chooser. */
async function choose(user: ReturnType<typeof open>['user'], ...files: File[]) {
  await user.upload(screen.getByTestId('snap-file-input'), files)
}

/** What a drag of files carries. */
function dragOf(...files: File[]) {
  return { dataTransfer: { types: ['Files'], files } }
}

/** An answer a test gives when it is ready, to hold a request open. */
function held() {
  let release: (reply: Reply) => void = () => {}
  const reply = new Promise<Reply>((resolve) => (release = resolve))
  return { reply, release: (value: Reply) => release(value) }
}

/** Returns the switch that stops the upload the sheet started, as the browser was given it. */
function uploadSignal(): AbortSignal | null | undefined {
  const call = vi.mocked(fetch).mock.calls.find(([input, init]) => init?.method === 'POST' && String(input).endsWith('/files'))
  return call?.[1]?.signal
}

/** Makes a file that claims a size without filling the test's memory with it. */
function fileOfSize(name: string, type: string, size: number): File {
  const file = testFile(name, type)
  Object.defineProperty(file, 'size', { value: size })
  return file
}

const PNG = () => testFile('lunch.png', 'image/png', 245_760)
const PDF = () => testFile('invoice.pdf', 'application/pdf', 1_887_437)

beforeEach(() => {
  // A computer with a mouse, unless a test says otherwise.
  stubMedia()
  // The test browser cannot make an address for a file, so the tests give it one to hand out.
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
})

describe('detailsToSend', () => {
  it('leaves out everything that was left empty', () => {
    expect(detailsToSend({ contact: '  ', category: '', labels: [], note: '' })).toEqual({})
  })

  it('sends what was filled in, without stray spaces', () => {
    expect(detailsToSend({ contact: ' Bluebird Coffee ', category: 'Meals', labels: ['Client A'], note: ' Lunch\n' })).toEqual({
      contact: 'Bluebird Coffee',
      category: 'Meals',
      labels: ['Client A'],
      note: 'Lunch',
    })
  })
})

describe('SnapReceiptSheet before a file is chosen', () => {
  it('says how to bring a receipt in and what is taken', () => {
    serve()
    open()
    const sheet = within(screen.getByRole('dialog', { name: 'Snap a receipt' }))
    expect(sheet.getByTestId('screen-title')).toHaveTextContent('Snap a receipt')
    expect(sheet.getByText('Lay it flat, fill the frame, and we do the rest.')).toBeInTheDocument()
    expect(sheet.getByTestId('snap-choose-files')).toHaveTextContent('Choose files')
    expect(sheet.getByText(/Drop receipts anywhere on this sheet/)).toBeInTheDocument()
    expect(sheet.getByText('JPEG, PNG, GIF or PDF, up to 50 MB each.')).toBeInTheDocument()
    expect(sheet.queryByTestId('snap-send')).toBeNull()
    expect(sheet.queryByTestId('snap-take-photo')).toBeNull()
    expect(sheet.getByTestId('close')).toHaveTextContent('Close')
  })

  it('puts the keyboard on Close, not on a field nobody sees', () => {
    serve()
    open()
    expect(screen.getByTestId('close')).toHaveFocus()
  })

  it('offers the camera on a phone, and says nothing of dropping', () => {
    stubMedia(TOUCH)
    serve()
    open()
    expect(screen.getByTestId('snap-take-photo')).toHaveTextContent('Take a photo')
    expect(screen.getByTestId('snap-camera-input')).toHaveAttribute('capture', 'environment')
    expect(screen.getByTestId('snap-choose-files')).toBeInTheDocument()
    expect(screen.queryByText(/Drop receipts/)).toBeNull()
  })

  it('closes at once, with nothing said and nowhere to go', async () => {
    serve()
    const { user, onClose, location } = open()
    await user.click(screen.getByTestId('close'))
    expect(onClose).toHaveBeenCalledOnce()
    expect(screen.queryByTestId('toast')).toBeNull()
    expect(screen.queryByTestId('dialog')).toBeNull()
    expect(location()).toBe('/ledger')
  })
})

describe('SnapReceiptSheet sending receipts', () => {
  it('sends a photo: the file, then the receipt, then back to the list with a notice', async () => {
    const server = serve()
    const { user, onClose, location, invalidate } = open()
    const file = PNG()
    await choose(user, file)

    const row = within(screen.getByTestId('upload-1'))
    expect(row.getByText('lunch.png')).toBeInTheDocument()
    expect(row.getByText('Photo · 240 KB')).toBeInTheDocument()
    expect(row.getByTestId('upload-preview')).toHaveAttribute('src', 'blob:preview')
    expect(screen.getByTestId('screen-title')).toHaveTextContent('Got it.')
    expect(screen.getByRole('heading', { name: 'Your receipt' })).toBeInTheDocument()
    expect(screen.getByTestId('close')).toHaveTextContent('Cancel')
    // Nothing leaves the device until Send.
    expect(server.calls(FILES)).toHaveLength(0)

    await user.click(screen.getByTestId('snap-send'))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(server.calls(FILES)).toHaveLength(1)
    expect(server.calls(ADD)).toHaveLength(1)
    expect(server.requests.indexOf(server.calls(FILES)[0])).toBeLessThan(server.requests.indexOf(server.calls(ADD)[0]))
    expect((server.calls(FILES)[0].body as FormData).get('file')).toBe(file)
    expect(server.calls(ADD)[0].body).toEqual({ file_id: 120 })
    expect(screen.getByTestId('toast')).toHaveTextContent('Receipt sent in. We will read it now.')
    expect(invalidate).toHaveBeenCalled()
    expect(location()).toBe('/snapclerk')
  })

  it('sends a PDF the same way', async () => {
    const server = serve()
    const { user, onClose } = open()
    await choose(user, PDF())
    expect(within(screen.getByTestId('upload-1')).getByText('PDF · 1.8 MB')).toBeInTheDocument()
    expect(screen.getByTestId('upload-page')).toBeInTheDocument()
    await user.click(screen.getByTestId('snap-send'))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(((server.calls(FILES)[0].body as FormData).get('file') as File).name).toBe('invoice.pdf')
  })

  it('sends what the sender knows about the receipt along with it', async () => {
    const server = serve()
    const { user, onClose } = open()
    await choose(user, PNG())
    await user.type(screen.getByLabelText('Paid to'), 'Bluebird Coffee')
    await user.type(screen.getByPlaceholderText('What was it for?'), 'Lunch with Sam')
    await user.click(screen.getByRole('button', { name: /^Category/ }))
    await user.click(await screen.findByRole('radio', { name: 'Meals' }))
    await user.click(screen.getByRole('button', { name: /^Labels/ }))
    await user.click(await screen.findByRole('checkbox', { name: 'Client A' }))
    await user.click(screen.getByTestId('picker-confirm'))
    await user.click(screen.getByTestId('snap-send'))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(server.calls(ADD)[0].body).toEqual({ file_id: 120, contact: 'Bluebird Coffee', category: 'Meals', labels: 'Client A', note: 'Lunch with Sam' })
  })

  it('sends several receipts, each in its own two calls, with the same details', async () => {
    const server = serve()
    const { user, onClose } = open()
    await choose(user, PNG(), PDF(), testFile('taxi.gif', 'image/gif'))
    expect(screen.getByRole('heading', { name: 'Your 3 receipts' })).toBeInTheDocument()
    expect(screen.getAllByTestId(/^upload-\d+$/)).toHaveLength(3)
    await user.type(screen.getByPlaceholderText('What was it for?'), 'Trip to Bend')
    expect(screen.getByTestId('snap-send')).toHaveTextContent('Send 3 receipts')

    await user.click(screen.getByTestId('snap-send'))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(server.calls(FILES).map((call) => ((call.body as FormData).get('file') as File).name).sort()).toEqual(['invoice.pdf', 'lunch.png', 'taxi.gif'])
    expect(server.calls(ADD).map((call) => (call.body as { file_id: number }).file_id).sort()).toEqual([120, 121, 122])
    expect(server.calls(ADD).every((call) => (call.body as { note: string }).note === 'Trip to Bend')).toBe(true)
    expect(screen.getByTestId('toast')).toHaveTextContent('3 receipts sent in. We will read them now.')
  })

  it('adds more files to the ones already chosen, and takes one off', async () => {
    serve()
    const { user } = open()
    await choose(user, PNG())
    expect(screen.getByTestId('snap-choose-files')).toHaveTextContent('Add more')
    await choose(user, PDF())
    expect(screen.getAllByTestId(/^upload-\d+$/)).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'Remove lunch.png' }))
    expect(screen.getAllByTestId(/^upload-\d+$/)).toHaveLength(1)
    expect(screen.getByTestId('snap-send')).toHaveTextContent('Send')
    await user.click(screen.getByRole('button', { name: 'Remove invoice.pdf' }))
    // With nothing left the sheet is back where it started.
    expect(screen.getByTestId('screen-title')).toHaveTextContent('Snap a receipt')
    expect(screen.queryByTestId('snap-send')).toBeNull()
  })

  it('shows each file busy while it is on its way, and cannot be sent twice', async () => {
    const upload = held()
    const server = serve({ [FILES]: () => upload.reply })
    const { user, onClose } = open()
    await choose(user, PNG())
    await user.click(screen.getByTestId('snap-send'))
    await waitFor(() => expect(screen.getByTestId('upload-1')).toHaveAttribute('data-status', 'uploading'))
    expect(within(screen.getByTestId('upload-1')).getByText('Uploading…')).toBeInTheDocument()
    expect(screen.getByTestId('snap-send')).toBeDisabled()
    expect(screen.getByTestId('snap-choose-files')).toBeDisabled()
    // The details went with the receipt, so they are no longer offered.
    expect(screen.queryByLabelText('Paid to')).toBeNull()
    await user.click(screen.getByTestId('snap-send'))
    expect(server.calls(FILES)).toHaveLength(1)

    upload.release(json(receiptFile(120)))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(server.calls(FILES)).toHaveLength(1)
    expect(server.calls(ADD)).toHaveLength(1)
  })
})

describe('SnapReceiptSheet refusing files', () => {
  it('refuses a file of the wrong type and says which and why', async () => {
    const server = serve()
    open()
    fireEvent.drop(window, dragOf(testFile('notes.txt', 'text/plain')))
    const refused = await screen.findByTestId('snap-refused')
    expect(refused).toHaveAttribute('role', 'alert')
    expect(refused).toHaveTextContent('We left one file out.')
    expect(refused).toHaveTextContent('notes.txt')
    expect(refused).toHaveTextContent('Only JPEG, PNG, GIF and PDF files can be uploaded.')
    expect(screen.queryByTestId(/^upload-\d+$/)).toBeNull()
    expect(screen.queryByTestId('snap-send')).toBeNull()
    expect(server.requests).toHaveLength(0)
  })

  it('refuses a photo the phone took in a format that is not taken', async () => {
    stubMedia(TOUCH)
    serve()
    const { user } = open()
    await user.upload(screen.getByTestId('snap-camera-input'), testFile('IMG_0042.heic', 'image/heic'))
    expect(await screen.findByTestId('snap-refused')).toHaveTextContent('IMG_0042.heic')
  })

  it('refuses a file over 50 MB before anything is uploaded', async () => {
    const server = serve()
    const { user } = open()
    await choose(user, fileOfSize('scan.pdf', 'application/pdf', 50 * 1024 * 1024 + 1))
    const refused = await screen.findByTestId('snap-refused')
    expect(refused).toHaveTextContent('scan.pdf')
    expect(refused).toHaveTextContent('This file is larger than 50 MB.')
    expect(server.requests).toHaveLength(0)
  })

  it('takes a file of exactly 50 MB', async () => {
    serve()
    const { user } = open()
    await choose(user, fileOfSize('scan.pdf', 'application/pdf', 50 * 1024 * 1024))
    expect(screen.getByTestId('upload-1')).toBeInTheDocument()
    expect(screen.queryByTestId('snap-refused')).toBeNull()
  })

  it('refuses an empty file', async () => {
    serve()
    const { user } = open()
    await choose(user, testFile('blank.png', 'image/png', 0))
    expect(await screen.findByTestId('snap-refused')).toHaveTextContent('This file is empty.')
  })

  it('keeps the good files of a mixed pick and names each one left out', async () => {
    serve()
    open()
    fireEvent.drop(window, dragOf(PNG(), testFile('notes.txt', 'text/plain'), testFile('clip.mov', 'video/quicktime'), PDF()))
    expect(await screen.findAllByTestId(/^upload-\d+$/)).toHaveLength(2)
    const refused = screen.getByTestId('snap-refused')
    expect(refused).toHaveTextContent('We left 2 files out.')
    expect(within(refused).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'notes.txt: Only JPEG, PNG, GIF and PDF files can be uploaded.',
      'clip.mov: Only JPEG, PNG, GIF and PDF files can be uploaded.',
    ])
    expect(screen.getByTestId('snap-send')).toHaveTextContent('Send 2 receipts')
  })

  it('refuses the same file a second time', async () => {
    serve()
    const { user } = open()
    const file = PNG()
    await choose(user, file)
    await choose(user, file)
    expect(screen.getAllByTestId(/^upload-\d+$/)).toHaveLength(1)
    expect(screen.getByTestId('snap-refused')).toHaveTextContent('It is already in the list.')
  })

  it('takes the refusals away once the rest is sent', async () => {
    const upload = held()
    serve({ [FILES]: () => upload.reply })
    const { user } = open()
    fireEvent.drop(window, dragOf(PNG(), testFile('notes.txt', 'text/plain')))
    await screen.findByTestId('snap-refused')
    await user.click(screen.getByTestId('snap-send'))
    await waitFor(() => expect(screen.queryByTestId('snap-refused')).toBeNull())
    upload.release(json(receiptFile(120)))
  })
})

describe('SnapReceiptSheet when sending fails', () => {
  it('shows an upload that failed, stays open, and sends it again on Retry', async () => {
    const server = serve({ [FILES]: fail('The server is having a bad day.', 500) })
    const { user, onClose, location } = open()
    await choose(user, PNG())
    await user.click(screen.getByTestId('snap-send'))

    const row = within(await screen.findByTestId('upload-1'))
    expect(await row.findByRole('alert')).toHaveTextContent('The server is having a bad day.')
    expect(screen.getByTestId('upload-1')).toHaveAttribute('data-status', 'failed')
    expect(screen.getByTestId('snap-failed-note')).toHaveTextContent('Nothing is lost. Try again, or take a receipt off the list.')
    expect(screen.getByTestId('snap-send')).toHaveTextContent('Try again')
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.queryByTestId('toast')).toBeNull()
    expect(location()).toBe('/ledger')
    expect(server.calls(ADD)).toHaveLength(0)

    server.on({ [FILES]: json(receiptFile(120)) })
    await user.click(screen.getByTestId('upload-retry-1'))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(server.calls(FILES)).toHaveLength(2)
    expect(server.calls(ADD)).toHaveLength(1)
    expect(screen.getByTestId('toast')).toHaveTextContent('Receipt sent in. We will read it now.')
  })

  it('shows the server\'s own reason for refusing a file', async () => {
    serve({ [FILES]: failFields({ file: 'The file is too large.' }) })
    const { user } = open()
    await choose(user, PNG())
    await user.click(screen.getByTestId('snap-send'))
    expect(await within(await screen.findByTestId('upload-1')).findByRole('alert')).toHaveTextContent('The file is too large.')
  })

  it('shows a receipt that could not be made, and makes it again without uploading the file twice', async () => {
    const server = serve({ [ADD]: fail('Snapclerk not found.') })
    const { user, onClose } = open()
    await choose(user, PNG())
    await user.type(screen.getByPlaceholderText('What was it for?'), 'Lunch')
    await user.click(screen.getByTestId('snap-send'))
    expect(await within(await screen.findByTestId('upload-1')).findByRole('alert')).toHaveTextContent('Snapclerk not found.')
    expect(onClose).not.toHaveBeenCalled()

    server.on({ [ADD]: json(pendingReceipt(1)) })
    await user.click(screen.getByTestId('snap-send'))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(server.calls(FILES)).toHaveLength(1)
    expect(server.calls(ADD)).toHaveLength(2)
    // The second try carries what the first one did.
    expect(server.calls(ADD)[1].body).toEqual({ file_id: 120, note: 'Lunch' })
  })

  it('says which went through when only some did, and finishes on another try', async () => {
    let nextId = 120
    const server = serve({
      [FILES]: (request) => (((request.body as FormData).get('file') as File).name === 'invoice.pdf' ? fail('That one is broken.', 500) : json(receiptFile(nextId++))),
    })
    const { user, onClose, invalidate } = open()
    await choose(user, PNG(), PDF())
    await user.click(screen.getByTestId('snap-send'))

    expect(await screen.findByTestId('snap-failed-note')).toHaveTextContent('1 of 2 went through.')
    expect(screen.getByTestId('upload-1')).toHaveAttribute('data-status', 'done')
    expect(within(screen.getByTestId('upload-1')).getByText('Sent')).toBeInTheDocument()
    expect(within(screen.getByTestId('upload-2')).getByRole('alert')).toHaveTextContent('That one is broken.')
    expect(onClose).not.toHaveBeenCalled()
    // The one that went through is already in the list behind the sheet.
    expect(invalidate).toHaveBeenCalled()

    server.on({ [FILES]: () => json(receiptFile(nextId++)) })
    await user.click(screen.getByTestId('snap-send'))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(screen.getByTestId('toast')).toHaveTextContent('2 receipts sent in. We will read them now.')
    expect(server.calls(ADD)).toHaveLength(2)
  })

  it('can drop the failed one and leave with what was sent', async () => {
    let nextId = 120
    serve({
      [FILES]: (request) => (((request.body as FormData).get('file') as File).name === 'invoice.pdf' ? fail('That one is broken.', 500) : json(receiptFile(nextId++))),
    })
    const { user, onClose, location } = open()
    await choose(user, PNG(), PDF())
    await user.click(screen.getByTestId('snap-send'))
    await screen.findByTestId('snap-failed-note')
    await user.click(screen.getByTestId('upload-remove-2'))
    expect(screen.queryByTestId('snap-failed-note')).toBeNull()
    await user.click(screen.getByTestId('close'))
    expect(onClose).toHaveBeenCalledOnce()
    expect(screen.getByTestId('toast')).toHaveTextContent('Receipt sent in. We will read it now.')
    expect(location()).toBe('/snapclerk')
  })
})

describe('SnapReceiptSheet drag and drop', () => {
  it('shows where to drop while files are over the window, and takes what is dropped', async () => {
    serve()
    open()
    expect(screen.queryByTestId('snap-drop-veil')).toBeNull()
    fireEvent.dragEnter(window, dragOf())
    expect(screen.getByTestId('snap-drop-veil')).toHaveTextContent('Drop to add')
    fireEvent.drop(window, dragOf(PNG(), PDF()))
    expect(screen.queryByTestId('snap-drop-veil')).toBeNull()
    expect(await screen.findAllByTestId(/^upload-\d+$/)).toHaveLength(2)
    expect(screen.getByText('lunch.png')).toBeInTheDocument()
    expect(screen.getByText('invoice.pdf')).toBeInTheDocument()
  })

  it('takes a drop that lands beside the sheet', async () => {
    serve()
    open()
    fireEvent.drop(document.body, dragOf(PNG()))
    expect(await screen.findByTestId('upload-1')).toBeInTheDocument()
  })

  it('hides the drop target when the files leave without landing', () => {
    serve()
    open()
    fireEvent.dragEnter(window, dragOf())
    fireEvent.dragLeave(window, dragOf())
    expect(screen.queryByTestId('snap-drop-veil')).toBeNull()
  })

  it('adds dropped files to the ones already chosen', async () => {
    serve()
    const { user } = open()
    await choose(user, PNG())
    fireEvent.drop(window, dragOf(PDF()))
    expect(await screen.findAllByTestId(/^upload-\d+$/)).toHaveLength(2)
    expect(screen.getByTestId('snap-send')).toHaveTextContent('Send 2 receipts')
  })

  it('takes no drop while receipts are on their way', async () => {
    const upload = held()
    serve({ [FILES]: () => upload.reply })
    const { user } = open()
    await choose(user, PNG())
    await user.click(screen.getByTestId('snap-send'))
    await waitFor(() => expect(screen.getByTestId('upload-1')).toHaveAttribute('data-status', 'uploading'))
    fireEvent.dragEnter(window, dragOf())
    expect(screen.queryByTestId('snap-drop-veil')).toBeNull()
    fireEvent.drop(window, dragOf(PDF()))
    expect(screen.getAllByTestId(/^upload-\d+$/)).toHaveLength(1)
    upload.release(json(receiptFile(120)))
  })
})

describe('SnapReceiptSheet closing', () => {
  it('asks before leaving a receipt that was chosen but not sent', async () => {
    const server = serve()
    const { user, onClose } = open()
    await choose(user, PNG())
    await user.click(screen.getByTestId('close'))
    expect(await screen.findByTestId('dialog-title')).toHaveTextContent('Leave without sending it?')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByTestId('upload-1')).toBeInTheDocument()

    await user.click(screen.getByTestId('close'))
    await user.click(await screen.findByTestId('dialog-confirm'))
    expect(onClose).toHaveBeenCalledOnce()
    expect(server.calls(FILES)).toHaveLength(0)
    expect(screen.queryByTestId('toast')).toBeNull()
  })

  it('counts the receipts it would leave behind', async () => {
    serve()
    const { user } = open()
    await choose(user, PNG(), PDF())
    await user.keyboard('{Escape}')
    expect(await screen.findByTestId('dialog-title')).toHaveTextContent('Leave without sending 2 receipts?')
  })

  it('asks before stopping an upload, and keeps sending when told to', async () => {
    const upload = held()
    const server = serve({ [FILES]: () => upload.reply })
    const { user, onClose } = open()
    await choose(user, PNG())
    await user.click(screen.getByTestId('snap-send'))
    await waitFor(() => expect(screen.getByTestId('upload-1')).toHaveAttribute('data-status', 'uploading'))

    await user.click(screen.getByTestId('close'))
    expect(await screen.findByTestId('dialog-title')).toHaveTextContent('Stop sending?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Receipts still on their way will not be sent in.')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(onClose).not.toHaveBeenCalled()
    expect(uploadSignal()?.aborted).toBe(false)

    upload.release(json(receiptFile(120)))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(server.calls(ADD)).toHaveLength(1)
  })

  it('stops the upload and closes when told to, making no receipt from it', async () => {
    const upload = held()
    const server = serve({ [FILES]: () => upload.reply })
    const { user, onClose, invalidate, location } = open()
    await choose(user, PNG())
    await user.click(screen.getByTestId('snap-send'))
    await waitFor(() => expect(screen.getByTestId('upload-1')).toHaveAttribute('data-status', 'uploading'))

    await user.click(screen.getByTestId('close'))
    await user.click(await screen.findByTestId('dialog-confirm'))
    expect(onClose).toHaveBeenCalledOnce()
    expect(uploadSignal()?.aborted).toBe(true)
    // Whatever did reach the server must show up, so the lists are loaded again.
    expect(invalidate).toHaveBeenCalled()
    expect(screen.queryByTestId('toast')).toBeNull()
    expect(location()).toBe('/ledger')

    upload.release(json(receiptFile(120)))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(server.calls(ADD)).toHaveLength(0)
  })
})
