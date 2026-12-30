//
// Date: 2026-12-30
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, renderHook, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fileFixture, rawEntryFixture } from '../../api/testing'
import { OverlayProvider } from '../../design/overlays'
import { signInForTest } from '../../test/render'
import { fail, json, mockServer, type Handler } from '../../test/server'
import { API } from './testing'
import { useStoredFileViewer } from './useStoredFileViewer'

const PHOTO = fileFixture({ id: 121, name: 'lunch.jpg', type: 'image/jpeg', url: 'https://cdn.test/121.jpg?sig=old' })
const PAPER = fileFixture({ id: 120, name: 'receipt.pdf', type: 'application/pdf', url: 'https://cdn.test/120.pdf?sig=old' })
const ENTRY = `GET ${API}/ledger/9`

/** The same two files as the server sends them a moment later, with new links. */
const FRESH = rawEntryFixture({
  files: [
    { ...PAPER, url: 'https://cdn.test/120.pdf?sig=new' },
    { ...PHOTO, url: 'https://cdn.test/121.jpg?sig=new' },
  ],
})

/** Runs the hook for an entry, inside the dialogs it reports a failure with. */
function renderViewer(ledgerId: number | undefined, routes: Record<string, Handler> = { [ENTRY]: json(FRESH) }) {
  signInForTest()
  const server = mockServer(routes)
  const wrapper = ({ children }: { children: ReactNode }) => <OverlayProvider>{children}</OverlayProvider>
  return { server, ...renderHook(() => useStoredFileViewer(ledgerId), { wrapper }) }
}

/** Stands in for the tab the browser opens, or for a browser that opens none. */
function stubTab(opens = true) {
  const tab = { opener: {} as unknown, location: { replace: vi.fn() }, close: vi.fn() }
  const open = vi.spyOn(window, 'open').mockReturnValue(opens ? (tab as unknown as Window) : null)
  return { tab, open }
}

afterEach(() => vi.restoreAllMocks())

describe('useStoredFileViewer', () => {
  it('shows nothing and fetches nothing at first', () => {
    const { result, server } = renderViewer(9)
    expect(result.current.viewed).toBeNull()
    expect(result.current.busyId).toBeNull()
    expect(server.requests).toHaveLength(0)
  })

  it('shows a picture in the viewer with a link fetched at the click, and closes it', async () => {
    const { open } = stubTab()
    const { result, server } = renderViewer(9)
    await act(() => result.current.open(PHOTO))
    expect(result.current.viewed).toEqual({ name: 'lunch.jpg', url: 'https://cdn.test/121.jpg?sig=new', as: 'picture' })
    expect(result.current.busyId).toBeNull()
    expect(server.calls(ENTRY)).toHaveLength(1)
    expect(open).not.toHaveBeenCalled()
    act(() => result.current.close())
    expect(result.current.viewed).toBeNull()
  })

  it('says which file is being fetched while the server answers', async () => {
    let answerNow: () => void = () => {}
    const held = new Promise<void>((resolve) => (answerNow = resolve))
    const { result } = renderViewer(9, { [ENTRY]: async () => (await held, { status: 200, body: FRESH }) })
    let opening: Promise<void> = Promise.resolve()
    act(() => {
      opening = result.current.open(PHOTO)
    })
    await waitFor(() => expect(result.current.busyId).toBe(121))
    answerNow()
    await act(() => opening)
    expect(result.current.busyId).toBeNull()
    expect(result.current.viewed?.as).toBe('picture')
  })

  it('opens any other file in a new tab that cannot reach this page, pointed at a fresh link', async () => {
    const { tab, open } = stubTab()
    const { result } = renderViewer(9)
    await act(() => result.current.open(PAPER))
    expect(open).toHaveBeenCalledWith('about:blank', '_blank')
    expect(tab.opener).toBeNull()
    expect(tab.location.replace).toHaveBeenCalledWith('https://cdn.test/120.pdf?sig=new')
    expect(result.current.viewed).toBeNull()
  })

  it('offers the fresh link as a button when the browser opens no tab', async () => {
    stubTab(false)
    const { result } = renderViewer(9)
    await act(() => result.current.open(PAPER))
    expect(result.current.viewed).toEqual({ name: 'receipt.pdf', url: 'https://cdn.test/120.pdf?sig=new', as: 'link' })
  })

  it('closes the empty tab and says why when the link cannot be fetched', async () => {
    const { tab } = stubTab()
    const { result } = renderViewer(9, { [ENTRY]: fail('Ledger entry not found.', 404) })
    await act(() => result.current.open(PAPER))
    expect(tab.close).toHaveBeenCalled()
    expect(tab.location.replace).not.toHaveBeenCalled()
    expect(result.current.viewed).toBeNull()
    expect(result.current.busyId).toBeNull()
    expect(await screen.findByTestId('dialog-title')).toHaveTextContent('The file did not open')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Ledger entry not found.')
  })

  it('says so when the file has been taken off the entry in the meantime', async () => {
    const { result } = renderViewer(9, { [ENTRY]: json(rawEntryFixture({ files: [] })) })
    await act(() => result.current.open(PHOTO))
    expect(result.current.viewed).toBeNull()
    expect(await screen.findByTestId('dialog-message')).toHaveTextContent('This file is no longer attached to the entry.')
  })

  it('does nothing without an entry to ask the server about', async () => {
    const { open } = stubTab()
    const { result, server } = renderViewer(undefined)
    await act(() => result.current.open(PAPER))
    await act(() => result.current.open(PHOTO))
    expect(open).not.toHaveBeenCalled()
    expect(server.requests).toHaveLength(0)
    expect(result.current.viewed).toBeNull()
  })
})
