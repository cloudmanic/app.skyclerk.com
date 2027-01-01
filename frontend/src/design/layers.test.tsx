//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { useLayer } from './layers'
import { Menu } from './menu'
import { Modal } from './modal'
import { SelectField } from './select'

/** A bare layer that a test can open and close. */
function Layer({ open = true, onEscape }: { open?: boolean; onEscape: () => void }) {
  useLayer(open, onEscape)
  return null
}

describe('useLayer', () => {
  it('gives Escape to the layer that opened last', async () => {
    const lower = vi.fn()
    const upper = vi.fn()
    const { rerender } = render(
      <>
        <Layer onEscape={lower} />
        <Layer open={false} onEscape={upper} />
      </>,
    )
    await userEvent.keyboard('{Escape}')
    expect(lower).toHaveBeenCalledTimes(1)

    rerender(
      <>
        <Layer onEscape={lower} />
        <Layer open onEscape={upper} />
      </>,
    )
    await userEvent.keyboard('{Escape}')
    expect(upper).toHaveBeenCalledTimes(1)
    expect(lower).toHaveBeenCalledTimes(1)

    rerender(<Layer onEscape={lower} />)
    await userEvent.keyboard('{Escape}')
    expect(upper).toHaveBeenCalledTimes(1)
    expect(lower).toHaveBeenCalledTimes(2)
  })

  it('runs the newest way out, not the one it was opened with', async () => {
    const first = vi.fn()
    const second = vi.fn()
    const { rerender } = render(<Layer onEscape={first} />)
    rerender(<Layer onEscape={second} />)
    await userEvent.keyboard('{Escape}')
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('keeps Escape from the page while something is open, and leaves every other key alone', async () => {
    const onPageKey = vi.fn()
    document.addEventListener('keydown', onPageKey)
    const { unmount } = render(<Layer onEscape={() => {}} />)
    await userEvent.keyboard('{Escape}')
    expect(onPageKey).not.toHaveBeenCalled()
    await userEvent.keyboard('a')
    expect(onPageKey).toHaveBeenCalledTimes(1)
    unmount()
    await userEvent.keyboard('{Escape}')
    expect(onPageKey).toHaveBeenCalledTimes(2)
    document.removeEventListener('keydown', onPageKey)
  })
})

describe('Escape in a sheet', () => {
  /** A modal with a menu and a list in it, and a second modal that can open above it. */
  function Page({ onClose }: { onClose: () => void }) {
    const [open, setOpen] = useState(true)
    const [asks, setAsks] = useState(false)
    if (!open) return <p>Closed</p>
    return (
      <Modal
        label="New project"
        onClose={() => {
          setOpen(false)
          onClose()
        }}
      >
        <Menu label="More" items={[{ id: 'edit', label: 'Edit', onSelect: () => {} }]} />
        <SelectField
          label="Terms"
          value={30}
          onChange={() => {}}
          options={[
            { value: 15, label: 'Net 15' },
            { value: 30, label: 'Net 30' },
          ]}
        />
        <button type="button" onClick={() => setAsks(true)}>
          Delete
        </button>
        {asks && (
          <Modal label="Are you sure?" onClose={() => setAsks(false)}>
            <button type="button">Yes</button>
          </Modal>
        )}
      </Modal>
    )
  }

  it('closes an open menu only, and the sheet the next time', async () => {
    const onClose = vi.fn()
    render(<Page onClose={onClose} />)
    await userEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.getByRole('menu')).toBeInTheDocument()

    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()

    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Closed')).toBeInTheDocument()
  })

  it('closes an open list only, and the sheet the next time', async () => {
    const onClose = vi.fn()
    render(<Page onClose={onClose} />)
    await userEvent.click(screen.getByRole('combobox', { name: 'Terms' }))
    expect(screen.getByRole('listbox')).toBeInTheDocument()

    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()

    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('still closes two stacked modals one at a time', async () => {
    const onClose = vi.fn()
    render(<Page onClose={onClose} />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(screen.getAllByRole('dialog')).toHaveLength(2)
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: 'New project' })).toBeInTheDocument()
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
