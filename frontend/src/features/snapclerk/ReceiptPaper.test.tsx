//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SnapClerk } from '../../api/types'
import { renderScreen } from '../../test/render'
import { LINK_KEEP_MS, originals, pictures } from './pictureCache'
import { ReceiptPaper } from './ReceiptPaper'
import { pendingReceipt, receiptFile } from './testing'

const FILE_ID = 4100

/** A moment so recent that the links loaded then still work. */
const LOADED_AT = Date.now()

/** A receipt whose links carry a number, so a test can tell an old link from a new one. */
function receiptWithLinks(sig: number, overrides: Partial<SnapClerk['file']> = {}): SnapClerk {
  return pendingReceipt(41, {
    file_id: FILE_ID,
    file: receiptFile(FILE_ID, { url: `https://cdn.test/r.jpg?sig=${sig}`, thumb_600_by_600_url: `https://cdn.test/r_thumb.jpg?sig=${sig}`, ...overrides }),
  })
}

/** The same receipt as a PDF. */
function pdfWithLinks(sig: number, thumb: string = `https://cdn.test/r_thumb.jpg?sig=${sig}`): SnapClerk {
  return receiptWithLinks(sig, { name: 'invoice.pdf', type: 'application/pdf', size: 1_887_437, url: `https://cdn.test/r.pdf?sig=${sig}`, thumb_600_by_600_url: thumb })
}

interface ReloadingProps {
  first: SnapClerk
  next: SnapClerk
  onReload: () => void
}

/** Holds a receipt the way a screen does: loading it again swaps in the copy with new links. */
function Reloading({ first, next, onReload }: ReloadingProps) {
  const [receipt, setReceipt] = useState(first)
  /** Stands in for the server's answer to a reload. */
  async function reload() {
    onReload()
    setReceipt(next)
    return next
  }
  return (
    <>
      <ReceiptPaper receipt={receipt} loadedAt={LOADED_AT} reload={reload} />
      <button onClick={() => void reload()}>Load again</button>
    </>
  )
}

describe('ReceiptPaper', () => {
  beforeEach(() => {
    // The remembered links outlive a test, so each one starts without any.
    originals.drop(FILE_ID)
    pictures.drop(FILE_ID)
  })

  it('shows a photo large, from the full file, with a link that opens it in a new tab', () => {
    renderScreen(<ReceiptPaper receipt={receiptWithLinks(1)} loadedAt={Date.now()} reload={vi.fn()} />)
    const picture = screen.getByTestId('receipt-picture')
    expect(picture).toHaveAttribute('src', 'https://cdn.test/r.jpg?sig=1')
    expect(picture).toHaveAttribute('alt', 'The receipt')
    const link = screen.getByTestId('receipt-file')
    expect(link).toHaveAttribute('href', 'https://cdn.test/r.jpg?sig=1')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
    expect(link).toHaveTextContent('View full size')
    expect(link).toHaveTextContent('receipt-4100.jpg · 179 KB')
  })

  it('says it is loading until the picture has arrived', () => {
    renderScreen(<ReceiptPaper receipt={receiptWithLinks(1)} loadedAt={Date.now()} reload={vi.fn()} />)
    expect(screen.getByText('Getting your receipt…')).toBeInTheDocument()
    fireEvent.load(screen.getByTestId('receipt-picture'))
    expect(screen.queryByText('Getting your receipt…')).toBeNull()
  })

  it('shows the first page of a PDF and opens the PDF itself', () => {
    renderScreen(<ReceiptPaper receipt={pdfWithLinks(1)} loadedAt={Date.now()} reload={vi.fn()} />)
    const picture = screen.getByTestId('receipt-picture')
    expect(picture).toHaveAttribute('src', 'https://cdn.test/r_thumb.jpg?sig=1')
    expect(picture).toHaveAttribute('alt', 'First page of the receipt')
    const link = screen.getByTestId('receipt-file')
    expect(link).toHaveAttribute('href', 'https://cdn.test/r.pdf?sig=1')
    expect(link).toHaveTextContent('Open the PDF')
    expect(link).toHaveTextContent('invoice.pdf · 1.8 MB')
  })

  it('still offers a PDF that has no picture of its first page', () => {
    renderScreen(<ReceiptPaper receipt={pdfWithLinks(1, '')} loadedAt={Date.now()} reload={vi.fn()} />)
    expect(screen.queryByTestId('receipt-picture')).toBeNull()
    expect(screen.getByTestId('receipt-file')).toHaveAttribute('href', 'https://cdn.test/r.pdf?sig=1')
    expect(screen.getByText('PDF')).toBeInTheDocument()
  })

  it('keeps the picture it is showing when the receipt is loaded again with new links', async () => {
    const { user } = renderScreen(<Reloading first={receiptWithLinks(1)} next={receiptWithLinks(2)} onReload={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Load again' }))
    // The picture is not downloaded again, but a click opens with the newest link.
    expect(screen.getByTestId('receipt-picture')).toHaveAttribute('src', 'https://cdn.test/r.jpg?sig=1')
    expect(screen.getByTestId('receipt-file')).toHaveAttribute('href', 'https://cdn.test/r.jpg?sig=2')
  })

  it('asks for new links when the picture does not load, and shows it from them', async () => {
    const onReload = vi.fn()
    renderScreen(<Reloading first={receiptWithLinks(1)} next={receiptWithLinks(2)} onReload={onReload} />)
    fireEvent.error(screen.getByTestId('receipt-picture'))
    await waitFor(() => expect(screen.getByTestId('receipt-picture')).toHaveAttribute('src', 'https://cdn.test/r.jpg?sig=2'))
    expect(onReload).toHaveBeenCalledOnce()
  })

  it('falls back to the newest link before asking the server', () => {
    const reload = vi.fn(async () => receiptWithLinks(3))
    // The remembered link is the old one; the receipt already carries a newer one.
    originals.urlFor(FILE_ID, 'https://cdn.test/r.jpg?sig=1')
    renderScreen(<ReceiptPaper receipt={receiptWithLinks(2)} loadedAt={Date.now()} reload={reload} />)
    expect(screen.getByTestId('receipt-picture')).toHaveAttribute('src', 'https://cdn.test/r.jpg?sig=1')
    fireEvent.error(screen.getByTestId('receipt-picture'))
    expect(screen.getByTestId('receipt-picture')).toHaveAttribute('src', 'https://cdn.test/r.jpg?sig=2')
    expect(reload).not.toHaveBeenCalled()
  })

  it('says so and offers another try when the picture cannot be loaded at all', async () => {
    const reload = vi.fn(async () => receiptWithLinks(1))
    const { user } = renderScreen(<ReceiptPaper receipt={receiptWithLinks(1)} loadedAt={Date.now()} reload={reload} />)
    fireEvent.error(screen.getByTestId('receipt-picture'))
    expect(await screen.findByText('We could not load the picture of this receipt.')).toBeInTheDocument()
    expect(reload).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: /try again/i }))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(2))
    // The links are tried again from the start.
    expect(await screen.findByTestId('receipt-picture')).toHaveAttribute('src', 'https://cdn.test/r.jpg?sig=1')
  })

  it('keeps the message when asking for new links fails too', async () => {
    const reload = vi.fn(async () => {
      throw new Error('offline')
    })
    renderScreen(<ReceiptPaper receipt={receiptWithLinks(1)} loadedAt={Date.now()} reload={reload} />)
    fireEvent.error(screen.getByTestId('receipt-picture'))
    expect(await screen.findByText('We could not load the picture of this receipt.')).toBeInTheDocument()
  })

  it('opens a young link as it is, without asking the server', async () => {
    const reload = vi.fn()
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    renderScreen(<ReceiptPaper receipt={receiptWithLinks(1)} loadedAt={Date.now() - LINK_KEEP_MS + 5000} reload={reload} />)
    // The browser follows the link by itself, so the click is not stopped.
    expect(fireEvent.click(screen.getByTestId('receipt-file'))).toBe(true)
    expect(reload).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
  })

  it('gets a fresh link before opening when the one on screen is old enough to have stopped working', async () => {
    const tab = { location: { href: '' }, close: vi.fn() }
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)
    const reload = vi.fn(async () => receiptWithLinks(2))
    renderScreen(<ReceiptPaper receipt={receiptWithLinks(1)} loadedAt={Date.now() - LINK_KEEP_MS - 1000} reload={reload} />)
    // The old link must not be followed.
    expect(fireEvent.click(screen.getByTestId('receipt-file'))).toBe(false)
    expect(open).toHaveBeenCalledWith('', '_blank')
    await waitFor(() => expect(tab.location.href).toBe('https://cdn.test/r.jpg?sig=2'))
    expect(reload).toHaveBeenCalledOnce()
    expect(tab.close).not.toHaveBeenCalled()
  })

  it('says so when a fresh link cannot be had, and closes the empty tab', async () => {
    const tab = { location: { href: '' }, close: vi.fn() }
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)
    const reload = vi.fn(async () => {
      throw new Error('The server is having a bad day.')
    })
    renderScreen(<ReceiptPaper receipt={receiptWithLinks(1)} loadedAt={Date.now() - LINK_KEEP_MS - 1000} reload={reload} />)
    fireEvent.click(screen.getByTestId('receipt-file'))
    expect(await screen.findByText('Could not open the receipt')).toBeInTheDocument()
    expect(tab.close).toHaveBeenCalledOnce()
    expect(tab.location.href).toBe('')
  })
})
