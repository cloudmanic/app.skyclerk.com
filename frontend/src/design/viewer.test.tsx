//
// Date: 2026-12-30
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FileViewer, useLocalFileViewer, type Viewed } from './viewer'

const PICTURE: Viewed = { name: 'lunch.jpg', url: 'https://cdn.test/lunch.jpg', as: 'picture' }
const LINK: Viewed = { name: 'bill.pdf', url: 'https://cdn.test/bill.pdf', as: 'link' }

afterEach(() => vi.restoreAllMocks())

describe('FileViewer', () => {
  it('shows a picture with its name, a way out and a way to open it in a tab', () => {
    render(<FileViewer viewed={PICTURE} onClose={vi.fn()} />)
    expect(screen.getByRole('dialog', { name: 'lunch.jpg' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'lunch.jpg' })).toHaveAttribute('src', 'https://cdn.test/lunch.jpg')
    const link = screen.getByTestId('file-viewer-link')
    expect(link).toHaveAttribute('href', 'https://cdn.test/lunch.jpg')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link).toHaveTextContent('Open in a new tab')
  })

  it('closes on its button and on Escape', async () => {
    const onClose = vi.fn()
    render(<FileViewer viewed={PICTURE} onClose={onClose} />)
    await userEvent.click(screen.getByTestId('file-viewer-close'))
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('stays open when a picture is opened in a tab', async () => {
    const onClose = vi.fn()
    render(<FileViewer viewed={PICTURE} onClose={onClose} />)
    const link = screen.getByTestId('file-viewer-link')
    link.addEventListener('click', (event) => event.preventDefault())
    await userEvent.click(link)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('offers only a button for a file the browser did not open, and closes once it is used', async () => {
    const onClose = vi.fn()
    render(<FileViewer viewed={LINK} onClose={onClose} />)
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByTestId('file-viewer')).toHaveTextContent('Your browser kept the file from opening by itself.')
    const link = screen.getByTestId('file-viewer-link')
    expect(link).toHaveAttribute('href', 'https://cdn.test/bill.pdf')
    link.addEventListener('click', (event) => event.preventDefault())
    await userEvent.click(link)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('has no way to a tab for a picture that must stay in the viewer', () => {
    render(<FileViewer viewed={{ ...PICTURE, url: 'blob:local', opensInTab: false }} onClose={vi.fn()} />)
    expect(screen.getByRole('img', { name: 'lunch.jpg' })).toHaveAttribute('src', 'blob:local')
    expect(screen.queryByTestId('file-viewer-link')).toBeNull()
    expect(screen.getByTestId('file-viewer-close')).toBeInTheDocument()
  })
})

describe('useLocalFileViewer', () => {
  const photo = new File(['p'], 'lunch.png', { type: 'image/png' })
  const paper = new File(['%PDF'], 'bill.pdf', { type: 'text/html' })
  let next = 0

  // The test browser cannot make an address for a file, so the tests give it some to hand out.
  beforeEach(() => {
    next = 0
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:file-${++next}`)
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  })

  /** Stands in for the tab the browser opens, or for a browser that opens none. */
  function stubTab(opens = true) {
    const tab = { opener: {} as unknown }
    const open = vi.spyOn(window, 'open').mockReturnValue(opens ? (tab as unknown as Window) : null)
    return { tab, open }
  }

  it('shows nothing at first', () => {
    const { result } = renderHook(() => useLocalFileViewer())
    expect(result.current.viewed).toBeNull()
  })

  it('shows a picture in the viewer, with no way to a tab, and closes it', () => {
    const { open } = stubTab()
    const { result } = renderHook(() => useLocalFileViewer())
    act(() => result.current.open(photo, 'picture'))
    expect(result.current.viewed).toEqual({ name: 'lunch.png', url: 'blob:file-1', as: 'picture', opensInTab: false })
    expect(URL.createObjectURL).toHaveBeenCalledWith(photo)
    expect(open).not.toHaveBeenCalled()
    act(() => result.current.close())
    expect(result.current.viewed).toBeNull()
  })

  it('opens a PDF in a new tab that cannot reach this page, always as a PDF', () => {
    const { tab, open } = stubTab()
    const { result } = renderHook(() => useLocalFileViewer())
    act(() => result.current.open(paper, 'pdf'))
    expect(open).toHaveBeenCalledWith('blob:file-1', '_blank')
    expect(tab.opener).toBeNull()
    expect(result.current.viewed).toBeNull()
    const sent = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob
    expect(sent).not.toBe(paper)
    expect(sent.type).toBe('application/pdf')
    expect(sent.size).toBe(paper.size)
  })

  it('offers the PDF as a button when the browser opens no tab', () => {
    stubTab(false)
    const { result } = renderHook(() => useLocalFileViewer())
    act(() => result.current.open(paper, 'pdf'))
    expect(result.current.viewed).toEqual({ name: 'bill.pdf', url: 'blob:file-1', as: 'link' })
  })

  it('makes one address for a file, however often it is opened', () => {
    stubTab()
    const { result } = renderHook(() => useLocalFileViewer())
    act(() => result.current.open(photo, 'picture'))
    act(() => result.current.close())
    act(() => result.current.open(photo, 'picture'))
    act(() => result.current.open(paper, 'pdf'))
    act(() => result.current.open(paper, 'pdf'))
    expect(URL.createObjectURL).toHaveBeenCalledTimes(2)
    expect(result.current.viewed?.url).toBe('blob:file-1')
  })

  it('keeps the addresses while the screen is open, and gives them back when it closes', () => {
    stubTab()
    const { result, unmount } = renderHook(() => useLocalFileViewer())
    act(() => result.current.open(photo, 'picture'))
    act(() => result.current.open(paper, 'pdf'))
    act(() => result.current.close())
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    unmount()
    expect(vi.mocked(URL.revokeObjectURL).mock.calls.map(([url]) => url)).toEqual(['blob:file-1', 'blob:file-2'])
  })
})
