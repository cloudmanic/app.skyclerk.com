//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { testFile } from './testing'
import { FilePreview, UploadRow } from './UploadRow'
import type { UploadItem, UploadStatus } from './uploads'

/** One chosen file in a state, for a row. */
function item(status: UploadStatus, overrides: Partial<UploadItem> = {}): UploadItem {
  return { key: 4, file: testFile('lunch.png', 'image/png', 245_760), status, error: null, fileId: null, ...overrides }
}

// The test browser cannot make an address for a file, so the tests give it one to hand out.
beforeEach(() => {
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
})

describe('FilePreview', () => {
  it('shows a chosen picture from the device, before anything is uploaded', () => {
    const file = testFile('lunch.png', 'image/png')
    render(<FilePreview file={file} />)
    expect(screen.getByTestId('upload-preview')).toHaveAttribute('src', 'blob:preview')
    expect(screen.getByTestId('upload-preview')).toHaveAttribute('alt', '')
    expect(URL.createObjectURL).toHaveBeenCalledWith(file)
  })

  it('gives the picture\'s address back when the row goes away', () => {
    const { unmount } = render(<FilePreview file={testFile('lunch.png', 'image/png')} />)
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    unmount()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview')
  })

  it('draws a page sign in place of a picture the browser cannot draw', () => {
    render(<FilePreview file={testFile('damaged.png', 'image/png')} />)
    fireEvent.error(screen.getByTestId('upload-preview'))
    expect(screen.getByTestId('upload-page')).toBeInTheDocument()
    expect(screen.queryByTestId('upload-preview')).toBeNull()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview')
  })

  it('draws a page sign for a PDF, which cannot be shown as a picture', () => {
    render(<FilePreview file={testFile('invoice.pdf', 'application/pdf')} />)
    expect(screen.getByTestId('upload-page')).toBeInTheDocument()
    expect(screen.queryByTestId('upload-preview')).toBeNull()
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })
})

describe('UploadRow', () => {
  it('shows a waiting file with its name and size, and lets it be taken off', async () => {
    const onRemove = vi.fn()
    render(<UploadRow item={item('ready')} onRemove={onRemove} onRetry={vi.fn()} />)
    const row = screen.getByTestId('upload-4')
    expect(row).toHaveAttribute('data-status', 'ready')
    expect(within(row).getByText('lunch.png')).toBeInTheDocument()
    expect(within(row).getByText('Photo · 240 KB')).toBeInTheDocument()
    expect(screen.queryByTestId('upload-retry-4')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Remove lunch.png' }))
    expect(onRemove).toHaveBeenCalledOnce()
  })

  it('says a PDF is a PDF', () => {
    render(<UploadRow item={item('ready', { file: testFile('invoice.pdf', 'application/pdf', 1_887_437) })} onRemove={vi.fn()} onRetry={vi.fn()} />)
    expect(screen.getByText('PDF · 1.8 MB')).toBeInTheDocument()
  })

  it.each([
    ['uploading', 'Uploading…'],
    ['filing', 'Filing…'],
  ] as const)('shows a file that is %s as busy, with nothing to press', (status, words) => {
    render(<UploadRow item={item(status)} onRemove={vi.fn()} onRetry={vi.fn()} />)
    expect(screen.getByTestId('upload-4')).toHaveAttribute('data-status', status)
    expect(screen.getByText(words)).toBeInTheDocument()
    expect(screen.getByRole('status', { name: `${words} lunch.png` })).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('ticks a file that went through', () => {
    render(<UploadRow item={item('done', { fileId: 120 })} onRemove={vi.fn()} onRetry={vi.fn()} />)
    const row = screen.getByTestId('upload-4')
    expect(within(row).getByText('Sent')).toHaveClass('text-in')
    expect(row.querySelector('svg[viewBox="0 0 22 18"]')).not.toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('says why a file failed and offers another try', async () => {
    const onRetry = vi.fn()
    const onRemove = vi.fn()
    render(<UploadRow item={item('failed', { error: 'The server is having a bad day.' })} onRemove={onRemove} onRetry={onRetry} />)
    expect(screen.getByRole('alert')).toHaveTextContent('The server is having a bad day.')
    // The size makes way for the reason.
    expect(screen.queryByText(/Photo ·/)).toBeNull()
    await userEvent.click(screen.getByTestId('upload-retry-4'))
    expect(onRetry).toHaveBeenCalledOnce()
    await userEvent.click(screen.getByTestId('upload-remove-4'))
    expect(onRemove).toHaveBeenCalledOnce()
  })
})
