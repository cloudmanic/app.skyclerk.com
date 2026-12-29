//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { FileSources } from './FileSources'
import { testFile } from './testing'

describe('FileSources', () => {
  it('offers the device\'s files as the main way on a computer', () => {
    render(<FileSources onFiles={vi.fn()} camera={false} />)
    expect(screen.getByTestId('snap-choose-files')).toHaveTextContent('Choose files')
    expect(screen.queryByTestId('snap-take-photo')).toBeNull()
    expect(screen.queryByTestId('snap-camera-input')).toBeNull()
    const input = screen.getByTestId('snap-file-input')
    expect(input).toHaveAttribute('type', 'file')
    expect(input).toHaveAttribute('multiple')
    expect(input.getAttribute('accept')).toContain('application/pdf')
    expect(input.getAttribute('accept')).toContain('.jpg')
  })

  it('offers the camera first on a phone', () => {
    render(<FileSources onFiles={vi.fn()} camera />)
    expect(screen.getByTestId('snap-take-photo')).toHaveTextContent('Take a photo')
    expect(screen.getByTestId('snap-choose-files')).toBeInTheDocument()
    const camera = screen.getByTestId('snap-camera-input')
    expect(camera).toHaveAttribute('accept', 'image/*')
    expect(camera).toHaveAttribute('capture', 'environment')
    expect(camera).not.toHaveAttribute('multiple')
  })

  it('opens the file chooser and the camera from their buttons', async () => {
    const clicked: string[] = []
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
      clicked.push(this.getAttribute('data-testid') ?? '')
    })
    render(<FileSources onFiles={vi.fn()} camera />)
    await userEvent.click(screen.getByTestId('snap-choose-files'))
    await userEvent.click(screen.getByTestId('snap-take-photo'))
    expect(clicked).toEqual(['snap-file-input', 'snap-camera-input'])
  })

  it('hands over every file that was picked', async () => {
    const onFiles = vi.fn()
    render(<FileSources onFiles={onFiles} camera={false} />)
    const files = [testFile('a.png', 'image/png'), testFile('b.pdf', 'application/pdf')]
    await userEvent.upload(screen.getByTestId('snap-file-input'), files)
    expect(onFiles).toHaveBeenCalledWith(files)
  })

  it('hands over a photo from the camera', async () => {
    const onFiles = vi.fn()
    render(<FileSources onFiles={onFiles} camera />)
    const photo = testFile('image.jpg', 'image/jpeg')
    await userEvent.upload(screen.getByTestId('snap-camera-input'), photo)
    expect(onFiles).toHaveBeenCalledWith([photo])
  })

  it('notices the same file picked a second time', async () => {
    const onFiles = vi.fn()
    render(<FileSources onFiles={onFiles} camera={false} />)
    const file = testFile('a.png', 'image/png')
    const input = screen.getByTestId<HTMLInputElement>('snap-file-input')
    await userEvent.upload(input, file)
    expect(input.value).toBe('')
    await userEvent.upload(input, file)
    expect(onFiles).toHaveBeenCalledTimes(2)
  })

  it('speaks of adding once there are files', () => {
    render(<FileSources onFiles={vi.fn()} camera more />)
    expect(screen.getByTestId('snap-choose-files')).toHaveTextContent('Add more')
    expect(screen.getByTestId('snap-take-photo')).toHaveTextContent('Take another')
  })

  it('cannot be used while it is switched off', () => {
    render(<FileSources onFiles={vi.fn()} camera disabled />)
    expect(screen.getByTestId('snap-choose-files')).toBeDisabled()
    expect(screen.getByTestId('snap-take-photo')).toBeDisabled()
  })

  it('keeps its inputs outside of where it is drawn, and takes them away with it', () => {
    const { container, unmount } = render(<FileSources onFiles={vi.fn()} camera />)
    expect(container.querySelector('input')).toBeNull()
    expect(document.body.querySelectorAll('input[type="file"]')).toHaveLength(2)
    unmount()
    expect(document.body.querySelector('input[type="file"]')).toBeNull()
  })
})
