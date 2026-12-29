//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fileFixture, rawEntryFixture } from '../../api/testing'
import { renderScreen } from '../../test/render'
import { fail, json, mockServer } from '../../test/server'
import { EntryFiles, isPicture } from './EntryFiles'
import { API } from './testing'

const PHOTO = fileFixture({ id: 121, name: 'lunch.jpg', type: 'image/jpeg', url: 'https://cdn.test/121_lunch.jpg?sig=old', thumb_600_by_600_url: 'https://cdn.test/121_thumb.jpg?sig=old' })
const PAPER = fileFixture({ id: 120, name: 'receipt.pdf', type: 'application/pdf', url: 'https://cdn.test/120_receipt.pdf?sig=old' })

/** The same two files as the server sends them a moment later, with new links. */
const FRESH = rawEntryFixture({
  files: [
    { ...PAPER, url: 'https://cdn.test/120_receipt.pdf?sig=new' },
    { ...PHOTO, url: 'https://cdn.test/121_lunch.jpg?sig=new' },
  ],
})

/** Stands in for the tab the browser opens, or for a browser that opens none. */
function stubTab(opens = true) {
  const tab = { opener: {} as unknown, location: { replace: vi.fn() }, close: vi.fn() }
  const open = vi.spyOn(window, 'open').mockReturnValue(opens ? (tab as unknown as Window) : null)
  return { tab, open }
}

afterEach(() => vi.restoreAllMocks())

describe('isPicture', () => {
  it('knows a picture by its kind or its name', () => {
    expect(isPicture({ name: 'a', type: 'image/png' })).toBe(true)
    expect(isPicture({ name: 'scan.JPEG', type: '' })).toBe(true)
    expect(isPicture({ name: 'receipt.pdf', type: 'application/pdf' })).toBe(false)
  })
})

describe('EntryFiles', () => {
  it('draws nothing for an entry without files', () => {
    renderScreen(<EntryFiles ledgerId={912} files={[]} />)
    expect(screen.queryByTestId('entry-files')).not.toBeInTheDocument()
  })

  it('counts the files and shows each with its name', () => {
    renderScreen(<EntryFiles ledgerId={912} files={[PAPER, PHOTO]} />)
    expect(screen.getByRole('heading', { name: '2 files' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open receipt.pdf' })).toHaveTextContent('PDF')
    expect(screen.getByRole('button', { name: 'Open lunch.jpg' })).not.toHaveTextContent('PDF')
  })

  it('says "1 file" for one', () => {
    renderScreen(<EntryFiles ledgerId={912} files={[PHOTO]} />)
    expect(screen.getByRole('heading', { name: '1 file' })).toBeInTheDocument()
  })

  it('shows a sheet of paper when a small picture does not load', () => {
    renderScreen(<EntryFiles ledgerId={912} files={[PHOTO]} />)
    const tile = screen.getByTestId('file-121')
    fireEvent.error(tile.querySelector('img') as HTMLImageElement)
    expect(tile.querySelector('img')).toBeNull()
    expect(tile.querySelector('svg')).not.toBeNull()
  })

  it('opens a picture in the viewer with a link fetched at the click, not the old one', async () => {
    const server = mockServer({ [`GET ${API}/ledger/912`]: json(FRESH) })
    const { open } = stubTab()
    const { user } = renderScreen(<EntryFiles ledgerId={912} files={[PAPER, PHOTO]} />)
    expect(server.requests).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Open lunch.jpg' }))
    const viewer = await screen.findByTestId('file-viewer')
    expect(server.calls(`GET ${API}/ledger/912`)).toHaveLength(1)
    expect(viewer.querySelector('img')).toHaveAttribute('src', 'https://cdn.test/121_lunch.jpg?sig=new')
    expect(screen.getByTestId('file-viewer-link')).toHaveAttribute('href', 'https://cdn.test/121_lunch.jpg?sig=new')
    expect(open).not.toHaveBeenCalled()
    await user.click(screen.getByTestId('file-viewer-close'))
    expect(screen.queryByTestId('file-viewer')).not.toBeInTheDocument()
  })

  it('fetches a new link at every click', async () => {
    const server = mockServer({ [`GET ${API}/ledger/912`]: json(FRESH) })
    const { user } = renderScreen(<EntryFiles ledgerId={912} files={[PHOTO]} />)
    await user.click(screen.getByRole('button', { name: 'Open lunch.jpg' }))
    await user.click(await screen.findByTestId('file-viewer-close'))
    await user.click(screen.getByRole('button', { name: 'Open lunch.jpg' }))
    await screen.findByTestId('file-viewer')
    expect(server.calls(`GET ${API}/ledger/912`)).toHaveLength(2)
  })

  it('opens a PDF in a new tab, pointed at a fresh link', async () => {
    mockServer({ [`GET ${API}/ledger/912`]: json(FRESH) })
    const { tab, open } = stubTab()
    const { user } = renderScreen(<EntryFiles ledgerId={912} files={[PAPER, PHOTO]} />)
    await user.click(screen.getByRole('button', { name: 'Open receipt.pdf' }))
    // The tab is opened during the click, before the link is known, or the browser would refuse it.
    expect(open).toHaveBeenCalledWith('about:blank', '_blank')
    await waitFor(() => expect(tab.location.replace).toHaveBeenCalledWith('https://cdn.test/120_receipt.pdf?sig=new'))
    expect(tab.opener).toBeNull()
    expect(screen.queryByTestId('file-viewer')).not.toBeInTheDocument()
  })

  it('offers the fresh link as a button when the browser opens no tab', async () => {
    mockServer({ [`GET ${API}/ledger/912`]: json(FRESH) })
    stubTab(false)
    const { user } = renderScreen(<EntryFiles ledgerId={912} files={[PAPER]} />)
    await user.click(screen.getByRole('button', { name: 'Open receipt.pdf' }))
    const link = await screen.findByTestId('file-viewer-link')
    expect(link).toHaveAttribute('href', 'https://cdn.test/120_receipt.pdf?sig=new')
    expect(link).toHaveAttribute('target', '_blank')
    expect(screen.getByTestId('file-viewer').querySelector('img')).toBeNull()
  })

  it('closes the empty tab and says why when the link cannot be fetched', async () => {
    mockServer({ [`GET ${API}/ledger/912`]: fail('The server is having a bad day.', 500) })
    const { tab } = stubTab()
    const { user } = renderScreen(<EntryFiles ledgerId={912} files={[PAPER]} />)
    await user.click(screen.getByRole('button', { name: 'Open receipt.pdf' }))
    expect(await screen.findByTestId('dialog-title')).toHaveTextContent('The file did not open')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('The server is having a bad day.')
    expect(tab.close).toHaveBeenCalled()
    expect(tab.location.replace).not.toHaveBeenCalled()
  })

  it('says so when the file has been taken off the entry in the meantime', async () => {
    mockServer({ [`GET ${API}/ledger/912`]: json(rawEntryFixture({ files: [] })) })
    const { user } = renderScreen(<EntryFiles ledgerId={912} files={[PHOTO]} />)
    await user.click(screen.getByRole('button', { name: 'Open lunch.jpg' }))
    expect(await screen.findByTestId('dialog-message')).toHaveTextContent('This file is no longer attached to the entry.')
    expect(screen.queryByTestId('file-viewer')).not.toBeInTheDocument()
  })
})
