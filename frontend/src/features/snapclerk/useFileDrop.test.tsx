//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { testFile } from './testing'
import { carriesFiles, useFileDrop } from './useFileDrop'

/** What a drag of files carries. */
function withFiles(...files: File[]) {
  return { dataTransfer: { types: ['Files'], files } }
}

/** What a drag of selected text carries. */
const TEXT = { dataTransfer: { types: ['text/plain'], files: [] } }

/** Draws whether files are being dragged over the window. */
function Probe({ onFiles, takes }: { onFiles: (files: File[]) => void; takes?: boolean }) {
  const dragging = useFileDrop(onFiles, takes)
  return <p data-testid="probe">{dragging ? 'dragging' : 'idle'}</p>
}

describe('carriesFiles', () => {
  it('is true only for a drag with files', () => {
    expect(carriesFiles(withFiles() as unknown as DragEvent)).toBe(true)
    expect(carriesFiles(TEXT as unknown as DragEvent)).toBe(false)
    expect(carriesFiles({ dataTransfer: null })).toBe(false)
  })
})

describe('useFileDrop', () => {
  it('hands over files dropped anywhere on the window', () => {
    const onFiles = vi.fn()
    render(<Probe onFiles={onFiles} />)
    const file = testFile('a.png', 'image/png')
    fireEvent.drop(window, withFiles(file))
    expect(onFiles).toHaveBeenCalledWith([file])
  })

  it('hands over files dropped on something inside the page', () => {
    const onFiles = vi.fn()
    render(<Probe onFiles={onFiles} />)
    fireEvent.drop(screen.getByTestId('probe'), withFiles(testFile('a.png', 'image/png'), testFile('b.pdf', 'application/pdf')))
    expect(onFiles.mock.calls[0][0]).toHaveLength(2)
  })

  it('says files are over the window until they leave or land', () => {
    render(<Probe onFiles={() => {}} />)
    fireEvent.dragEnter(window, withFiles())
    expect(screen.getByTestId('probe')).toHaveTextContent('dragging')
    fireEvent.dragLeave(window, withFiles())
    expect(screen.getByTestId('probe')).toHaveTextContent('idle')
    fireEvent.dragEnter(window, withFiles())
    fireEvent.drop(window, withFiles(testFile('a.png', 'image/png')))
    expect(screen.getByTestId('probe')).toHaveTextContent('idle')
  })

  it('stays on while the files move from one part of the page to another', () => {
    render(<Probe onFiles={() => {}} />)
    fireEvent.dragEnter(window, withFiles())
    fireEvent.dragEnter(screen.getByTestId('probe'), withFiles())
    fireEvent.dragLeave(window, withFiles())
    expect(screen.getByTestId('probe')).toHaveTextContent('dragging')
    fireEvent.dragLeave(screen.getByTestId('probe'), withFiles())
    expect(screen.getByTestId('probe')).toHaveTextContent('idle')
  })

  it('ignores a drag of text', () => {
    const onFiles = vi.fn()
    render(<Probe onFiles={onFiles} />)
    fireEvent.dragEnter(window, TEXT)
    expect(screen.getByTestId('probe')).toHaveTextContent('idle')
    fireEvent.drop(window, TEXT)
    expect(onFiles).not.toHaveBeenCalled()
  })

  it('stops the browser from opening a dropped file', () => {
    render(<Probe onFiles={() => {}} />)
    // fireEvent returns false when the event was cancelled.
    expect(fireEvent.dragOver(window, withFiles())).toBe(false)
    expect(fireEvent.drop(window, withFiles(testFile('a.png', 'image/png')))).toBe(false)
    expect(fireEvent.dragOver(window, TEXT)).toBe(true)
  })

  it('stops a drop but ignores its files while it does not take any', () => {
    const onFiles = vi.fn()
    render(<Probe onFiles={onFiles} takes={false} />)
    fireEvent.dragEnter(window, withFiles())
    expect(screen.getByTestId('probe')).toHaveTextContent('idle')
    expect(fireEvent.drop(window, withFiles(testFile('a.png', 'image/png')))).toBe(false)
    expect(onFiles).not.toHaveBeenCalled()
  })

  it('does not call the handler for a drop without files in it', () => {
    const onFiles = vi.fn()
    render(<Probe onFiles={onFiles} />)
    fireEvent.drop(window, withFiles())
    expect(onFiles).not.toHaveBeenCalled()
  })

  it('stops listening when it leaves the screen', () => {
    const onFiles = vi.fn()
    const { unmount } = render(<Probe onFiles={onFiles} />)
    unmount()
    fireEvent.drop(window, withFiles(testFile('a.png', 'image/png')))
    expect(onFiles).not.toHaveBeenCalled()
  })
})
