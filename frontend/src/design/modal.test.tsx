//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Modal } from './modal'

beforeEach(() => {
  // The test browser lays nothing out, so it calls every element hidden. The modal skips hidden elements when
  // it looks for what Tab can reach, so here an element counts as shown when it is in the page and not marked hidden.
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (this: HTMLElement) {
    return this.isConnected && !this.closest('[hidden]') ? this.parentElement : null
  })
})

/** A page with a button that opens a modal, as a screen has. */
function Page({ children, onClose, closable = true }: { children?: ReactNode; onClose?: () => void; closable?: boolean }) {
  const [open, setOpen] = useState(false)
  /** Closes the modal and tells the test. */
  function close() {
    setOpen(false)
    onClose?.()
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <button type="button">Elsewhere on the page</button>
      {open && (
        <Modal label="Edit entry" onClose={closable ? close : undefined}>
          {children}
          <button type="button" onClick={close}>
            Done
          </button>
        </Modal>
      )}
    </>
  )
}

/** Returns the dark veil behind the open modal. */
function veil(): HTMLElement {
  return screen.getByRole('dialog').previousElementSibling as HTMLElement
}

describe('Modal', () => {
  it('is a named dialog above the page', () => {
    render(
      <Modal label="Edit entry">Body</Modal>,
    )
    const dialog = screen.getByRole('dialog', { name: 'Edit entry' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveTextContent('Body')
  })

  it('is drawn at the end of the page, outside whatever opened it', () => {
    const { container } = render(
      <div data-testid="screen">
        <Modal label="Edit entry">
          <p>Body</p>
        </Modal>
      </div>,
    )
    expect(container).not.toContainElement(screen.getByRole('dialog'))
    expect(document.body).toContainElement(screen.getByRole('dialog'))
  })

  it('closes on Escape', async () => {
    const onClose = vi.fn()
    render(<Page onClose={onClose} />)
    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('closes on a click on the veil, and not on a click inside the box', async () => {
    const onClose = vi.fn()
    render(
      <Page onClose={onClose}>
        <p>Body</p>
      </Page>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    await userEvent.click(screen.getByText('Body'))
    expect(onClose).not.toHaveBeenCalled()
    await userEvent.click(veil())
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('cannot be backed out of when it must be answered', async () => {
    render(<Page closable={false} />)
    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    await userEvent.keyboard('{Escape}')
    await userEvent.click(veil())
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('uses the newest way to close it, not the one it was opened with', async () => {
    const first = vi.fn()
    const second = vi.fn()
    const { rerender } = render(<Modal label="Edit entry" onClose={first}>Body</Modal>)
    rerender(<Modal label="Edit entry" onClose={second}>Body</Modal>)
    await userEvent.keyboard('{Escape}')
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('does not let Escape reach the page behind it', async () => {
    const onPageKey = vi.fn()
    document.addEventListener('keydown', onPageKey)
    render(<Modal label="Edit entry" onClose={() => {}}>Body</Modal>)
    await userEvent.keyboard('{Escape}')
    expect(onPageKey).not.toHaveBeenCalled()
    await userEvent.keyboard('a')
    expect(onPageKey).toHaveBeenCalledTimes(1)
    document.removeEventListener('keydown', onPageKey)
  })

  describe('the keyboard', () => {
    it('goes to the first field when the modal opens', async () => {
      render(
        <Page>
          <button type="button">Before the field</button>
          <input aria-label="Name" />
          <input aria-label="Email" />
        </Page>,
      )
      await userEvent.click(screen.getByRole('button', { name: 'Open' }))
      expect(screen.getByLabelText('Name')).toHaveFocus()
    })

    it('goes back to where it was, also from a field that takes it by itself', async () => {
      render(
        <Page>
          <input aria-label="Name" autoFocus />
        </Page>,
      )
      await userEvent.click(screen.getByRole('button', { name: 'Open' }))
      expect(screen.getByLabelText('Name')).toHaveFocus()
      await userEvent.keyboard('{Escape}')
      expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus()
    })

    it('goes to the chosen radio button when a group comes first', async () => {
      render(
        <Page>
          <input type="radio" name="role" aria-label="Admin" />
          <input type="radio" name="role" aria-label="Member" defaultChecked />
          <input aria-label="Rate" />
        </Page>,
      )
      await userEvent.click(screen.getByRole('button', { name: 'Open' }))
      expect(screen.getByRole('radio', { name: 'Member' })).toHaveFocus()
    })

    it('goes to a text area when that is the first field', async () => {
      render(
        <Page>
          <input type="hidden" name="id" />
          <textarea aria-label="Note" />
        </Page>,
      )
      await userEvent.click(screen.getByRole('button', { name: 'Open' }))
      expect(screen.getByLabelText('Note')).toHaveFocus()
    })

    it('goes to the first field that can be used, past one that is disabled', async () => {
      render(
        <Page>
          <input aria-label="Email" disabled />
          <textarea aria-label="Locked note" disabled />
          <input aria-label="Name" />
        </Page>,
      )
      await userEvent.click(screen.getByRole('button', { name: 'Open' }))
      expect(screen.getByLabelText('Name')).toHaveFocus()
    })

    it('goes to a button when every field is disabled', async () => {
      render(
        <Page>
          <input aria-label="Email" disabled />
        </Page>,
      )
      await userEvent.click(screen.getByRole('button', { name: 'Open' }))
      expect(screen.getByRole('button', { name: 'Done' })).toHaveFocus()
    })

    it('goes to the box when the first field cannot take it, as a file input that is not shown cannot', async () => {
      vi.spyOn(HTMLInputElement.prototype, 'focus').mockImplementation(() => {})
      render(
        <Page>
          <input type="file" aria-label="Receipt" />
        </Page>,
      )
      await userEvent.click(screen.getByRole('button', { name: 'Open' }))
      expect(screen.getByRole('dialog')).toHaveFocus()
    })

    it('goes to the first button when there is no field', async () => {
      render(
        <Page>
          <button type="button" disabled>
            Not ready
          </button>
          <button type="button">Add income</button>
        </Page>,
      )
      await userEvent.click(screen.getByRole('button', { name: 'Open' }))
      expect(screen.getByRole('button', { name: 'Add income' })).toHaveFocus()
    })

    it('goes to the box itself when there is nothing in it to use', () => {
      render(
        <Modal label="Working">
          <p>Saving…</p>
        </Modal>,
      )
      expect(screen.getByRole('dialog')).toHaveFocus()
    })

    it('goes back to where it was when the modal closes', async () => {
      render(<Page />)
      const opener = screen.getByRole('button', { name: 'Open' })
      await userEvent.click(opener)
      expect(opener).not.toHaveFocus()
      await userEvent.keyboard('{Escape}')
      expect(opener).toHaveFocus()
    })

    it('stays inside the modal when Tab is pressed on its last control', async () => {
      render(
        <Page>
          <input aria-label="Name" />
          <button type="button">Middle</button>
        </Page>,
      )
      await userEvent.click(screen.getByRole('button', { name: 'Open' }))
      expect(screen.getByLabelText('Name')).toHaveFocus()
      await userEvent.tab()
      expect(screen.getByRole('button', { name: 'Middle' })).toHaveFocus()
      await userEvent.tab()
      expect(screen.getByRole('button', { name: 'Done' })).toHaveFocus()
      await userEvent.tab()
      expect(screen.getByLabelText('Name')).toHaveFocus()
    })

    it('stays inside the modal when Shift+Tab is pressed on its first control', async () => {
      render(
        <Page>
          <input aria-label="Name" />
          <button type="button">Middle</button>
        </Page>,
      )
      await userEvent.click(screen.getByRole('button', { name: 'Open' }))
      await userEvent.tab({ shift: true })
      expect(screen.getByRole('button', { name: 'Done' })).toHaveFocus()
      await userEvent.tab({ shift: true })
      expect(screen.getByRole('button', { name: 'Middle' })).toHaveFocus()
    })

    it('comes back into the modal when it has got out', async () => {
      render(
        <Page>
          <input aria-label="Name" />
        </Page>,
      )
      await userEvent.click(screen.getByRole('button', { name: 'Open' }))
      screen.getByRole('button', { name: 'Elsewhere on the page' }).focus()
      await userEvent.tab()
      expect(screen.getByLabelText('Name')).toHaveFocus()

      screen.getByRole('button', { name: 'Elsewhere on the page' }).focus()
      await userEvent.tab({ shift: true })
      expect(screen.getByRole('button', { name: 'Done' })).toHaveFocus()
    })

    it('skips what is disabled or hidden', async () => {
      render(
        <Page>
          <input aria-label="Name" />
          <button type="button" disabled>
            Disabled
          </button>
          <div hidden>
            <button type="button">Hidden</button>
          </div>
          <span tabIndex={-1}>Not a stop</span>
        </Page>,
      )
      await userEvent.click(screen.getByRole('button', { name: 'Open' }))
      await userEvent.tab()
      expect(screen.getByRole('button', { name: 'Done' })).toHaveFocus()
      await userEvent.tab()
      expect(screen.getByLabelText('Name')).toHaveFocus()
    })

    it('keeps Tab from leaving a modal that has nothing to stop on', async () => {
      render(
        <>
          <button type="button">Elsewhere on the page</button>
          <Modal label="Working">
            <p>Saving…</p>
          </Modal>
        </>,
      )
      await userEvent.tab()
      expect(screen.getByRole('button', { name: 'Elsewhere on the page' })).not.toHaveFocus()
      await userEvent.tab({ shift: true })
      expect(screen.getByRole('button', { name: 'Elsewhere on the page' })).not.toHaveFocus()
    })
  })

  describe('the page behind', () => {
    it('cannot be scrolled while a modal is open, and can again after', async () => {
      render(<Page />)
      expect(document.documentElement.style.overflow).toBe('')
      await userEvent.click(screen.getByRole('button', { name: 'Open' }))
      expect(document.documentElement.style.overflow).toBe('hidden')
      await userEvent.keyboard('{Escape}')
      expect(document.documentElement.style.overflow).toBe('')
    })
  })

  describe('one modal above another', () => {
    /** A modal with a button that opens a second modal above it. */
    function Stack({ onCloseLower, onCloseUpper }: { onCloseLower: () => void; onCloseUpper: () => void }) {
      const [lower, setLower] = useState(true)
      const [upper, setUpper] = useState(false)
      if (!lower) return <p>All closed</p>
      return (
        <Modal
          label="Entry"
          onClose={() => {
            setLower(false)
            onCloseLower()
          }}
        >
          <button type="button" onClick={() => setUpper(true)}>
            Delete
          </button>
          <button type="button">Save</button>
          {upper && (
            <Modal
              label="Delete this entry?"
              onClose={() => {
                setUpper(false)
                onCloseUpper()
              }}
            >
              <button type="button">Cancel</button>
              <button type="button">Yes, delete</button>
            </Modal>
          )}
        </Modal>
      )
    }

    it('closes only the top one on Escape, then the one under it', async () => {
      const onCloseLower = vi.fn()
      const onCloseUpper = vi.fn()
      render(<Stack onCloseLower={onCloseLower} onCloseUpper={onCloseUpper} />)
      await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
      expect(screen.getAllByRole('dialog')).toHaveLength(2)

      await userEvent.keyboard('{Escape}')
      expect(onCloseUpper).toHaveBeenCalledTimes(1)
      expect(onCloseLower).not.toHaveBeenCalled()
      expect(screen.getByRole('dialog', { name: 'Entry' })).toBeInTheDocument()

      await userEvent.keyboard('{Escape}')
      expect(onCloseLower).toHaveBeenCalledTimes(1)
      expect(screen.getByText('All closed')).toBeInTheDocument()
    })

    it('keeps the keyboard in the top one, and gives it back to the lower one after', async () => {
      render(<Stack onCloseLower={() => {}} onCloseUpper={() => {}} />)
      const opener = screen.getByRole('button', { name: 'Delete' })
      expect(opener).toHaveFocus()
      await userEvent.click(opener)
      expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
      await userEvent.tab()
      expect(screen.getByRole('button', { name: 'Yes, delete' })).toHaveFocus()
      await userEvent.tab()
      expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()

      await userEvent.keyboard('{Escape}')
      expect(opener).toHaveFocus()
      await userEvent.tab()
      expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus()
      await userEvent.tab()
      expect(opener).toHaveFocus()
    })

    it('keeps the page from scrolling until the last one is closed', async () => {
      render(<Stack onCloseLower={() => {}} onCloseUpper={() => {}} />)
      await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
      await userEvent.keyboard('{Escape}')
      expect(document.documentElement.style.overflow).toBe('hidden')
      await userEvent.keyboard('{Escape}')
      expect(document.documentElement.style.overflow).toBe('')
    })
  })

  it('sits at the foot of a phone when it is a sheet', () => {
    const centered = render(<Modal label="One">Body</Modal>)
    const placedCenter = (screen.getByRole('dialog').parentElement as HTMLElement).className
    centered.unmount()
    render(<Modal label="Two" placement="sheet">Body</Modal>)
    expect((screen.getByRole('dialog').parentElement as HTMLElement).className).not.toBe(placedCenter)
  })

  it('takes classes for its box', () => {
    render(<Modal label="Edit entry" className="w-full">Body</Modal>)
    expect(screen.getByRole('dialog')).toHaveClass('w-full')
  })
})

describe('Tab in a modal with radio buttons', () => {
  /** Draws a modal that ends with a group of two answers. */
  function draw(chosen: 'one' | 'two' | null) {
    render(
      <Modal label="Edit entry">
        <button type="button">First</button>
        {['one', 'two'].map((value) => (
          <input key={value} type="radio" name="rate" aria-label={value} checked={value === chosen} onChange={() => {}} />
        ))}
      </Modal>,
    )
  }

  it('goes from the chosen answer to the first control, as the answers are one stop together', async () => {
    draw('one')
    screen.getByRole('radio', { name: 'one' }).focus()
    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus()
  })

  it('goes back from the first control to the chosen answer', async () => {
    draw('one')
    screen.getByRole('button', { name: 'First' }).focus()
    await userEvent.tab({ shift: true })
    expect(screen.getByRole('radio', { name: 'one' })).toHaveFocus()
  })

  it('goes on from any answer when none is chosen', async () => {
    draw(null)
    for (const name of ['one', 'two']) {
      screen.getByRole('radio', { name }).focus()
      await userEvent.tab()
      expect(screen.getByRole('button', { name: 'First' })).toHaveFocus()
    }
  })
})
