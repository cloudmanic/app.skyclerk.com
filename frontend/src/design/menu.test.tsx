//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Pill } from './buttons'
import { keepInView, Menu, nextByLetter, placeBy, type MenuItem } from './menu'
import { Modal } from './modal'

/** Four actions as a row of projects has them, with the danger item not at the end. */
function projectItems(onSelect: (id: string) => void = () => {}): MenuItem[] {
  return [
    { id: 'edit', label: 'Edit', icon: <svg data-testid="pencil" />, onSelect: () => onSelect('edit') },
    { id: 'delete', label: 'Delete', danger: true, onSelect: () => onSelect('delete') },
    { id: 'duplicate', label: 'Duplicate', onSelect: () => onSelect('duplicate') },
    { id: 'archive', label: 'Archive', disabled: true, onSelect: () => onSelect('archive') },
  ]
}

/** Returns the round button of the menu. */
const button = () => screen.getByRole('button', { name: 'More for Website refresh' })

/** Returns one action of the open menu. */
const item = (name: string) => screen.getByRole('menuitem', { name })

/** Draws a menu beside another button, as on a row, and returns what the test watches. */
function setUp() {
  const onSelect = vi.fn()
  const onOther = vi.fn()
  render(
    <>
      <Menu label="More for Website refresh" items={projectItems(onSelect)} />
      <button type="button" onClick={onOther}>
        Under it
      </button>
    </>,
  )
  return { onSelect, onOther }
}

describe('Menu', () => {
  it('is a named button that says it has a menu, and is closed at first', () => {
    setUp()
    expect(button()).toHaveAttribute('aria-haspopup', 'menu')
    expect(button()).toHaveAttribute('aria-expanded', 'false')
    expect(button()).not.toHaveAttribute('aria-controls')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('draws nothing when it has no items', () => {
    const { container } = render(<Menu label="More" items={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('puts danger items last and keeps the order of the rest', async () => {
    setUp()
    await userEvent.click(button())
    expect(screen.getAllByRole('menuitem').map((each) => each.textContent)).toEqual(['Edit', 'Duplicate', 'Archive', 'Delete'])
    expect(item('Delete')).toHaveClass('text-out')
    expect(within(item('Edit')).getByTestId('pencil')).toBeInTheDocument()
  })

  it.each([
    ['{Enter}', 'Edit'],
    ['[Space]', 'Edit'],
    ['{ArrowDown}', 'Edit'],
    ['{ArrowUp}', 'Delete'],
  ])('opens with %s on "%s"', async (key, name) => {
    const { onSelect } = setUp()
    await userEvent.tab()
    expect(button()).toHaveFocus()
    await userEvent.keyboard(key)
    expect(item(name)).toHaveFocus()
    expect(button()).toHaveAttribute('aria-expanded', 'true')
    expect(button()).toHaveAttribute('aria-controls', screen.getByRole('menu').id)
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('opens with a click on the first item, and a second click on the button closes it', async () => {
    setUp()
    await userEvent.click(button())
    expect(item('Edit')).toHaveFocus()
    expect(screen.getByRole('menu')).toHaveAccessibleName('More for Website refresh')
    await userEvent.click(button())
    expect(screen.queryByRole('menu')).toBeNull()
    expect(button()).toHaveFocus()
  })

  it('moves with the arrows, goes around at both ends, and jumps with Home and End', async () => {
    setUp()
    await userEvent.click(button())
    await userEvent.keyboard('{ArrowDown}')
    expect(item('Duplicate')).toHaveFocus()
    await userEvent.keyboard('{ArrowUp}{ArrowUp}')
    expect(item('Delete')).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}')
    expect(item('Edit')).toHaveFocus()
    await userEvent.keyboard('{End}')
    expect(item('Delete')).toHaveFocus()
    await userEvent.keyboard('{Home}')
    expect(item('Edit')).toHaveFocus()
  })

  it('jumps to the next item that starts with a letter, and stays when none does', async () => {
    setUp()
    await userEvent.click(button())
    await userEvent.keyboard('d')
    expect(item('Duplicate')).toHaveFocus()
    await userEvent.keyboard('D')
    expect(item('Delete')).toHaveFocus()
    await userEvent.keyboard('d')
    expect(item('Duplicate')).toHaveFocus()
    await userEvent.keyboard('z')
    expect(item('Duplicate')).toHaveFocus()
  })

  it('keeps the letters it uses from the shortcuts of the page', async () => {
    const onPageKey = vi.fn()
    document.addEventListener('keydown', onPageKey)
    setUp()
    await userEvent.click(button())
    await userEvent.keyboard('d')
    document.removeEventListener('keydown', onPageKey)
    expect(onPageKey).not.toHaveBeenCalled()
  })

  it('makes the item under the pointer the current one', async () => {
    setUp()
    await userEvent.click(button())
    await userEvent.hover(item('Duplicate'))
    expect(item('Duplicate')).toHaveFocus()
  })

  it('runs an action by click and by Enter', async () => {
    const { onSelect } = setUp()
    await userEvent.click(button())
    await userEvent.click(item('Duplicate'))
    expect(onSelect).toHaveBeenLastCalledWith('duplicate')
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(onSelect).toHaveBeenLastCalledWith('edit')
    expect(onSelect).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('does not choose with the Enter that opened it, while that is still held down', async () => {
    const { onSelect } = setUp()
    await userEvent.click(button())
    expect(fireEvent.keyDown(item('Edit'), { key: 'Enter', repeat: true })).toBe(false)
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('runs an action only after the menu is gone and the keyboard is back on the button', async () => {
    const seen = vi.fn()
    render(<Menu label="More for Website refresh" items={[{ id: 'edit', label: 'Edit', onSelect: () => seen(screen.queryByRole('menu'), document.activeElement) }]} />)
    await userEvent.click(button())
    await userEvent.click(item('Edit'))
    expect(seen).toHaveBeenCalledExactlyOnceWith(null, button())
  })

  it('gives the keyboard back to the button after a dialog that an action opened', async () => {
    /** A menu whose action asks a question. */
    function Page() {
      const [asks, setAsks] = useState(false)
      return (
        <>
          <Menu label="More for Website refresh" items={[{ id: 'delete', label: 'Delete', onSelect: () => setAsks(true) }]} />
          {asks && (
            <Modal label="Delete it?" onClose={() => setAsks(false)}>
              <button type="button">Yes</button>
            </Modal>
          )}
        </>
      )
    }
    render(<Page />)
    await userEvent.click(button())
    await userEvent.click(item('Delete'))
    expect(screen.getByRole('button', { name: 'Yes' })).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(button()).toHaveFocus()
  })

  it('lets a disabled item take the keyboard but do nothing', async () => {
    const { onSelect } = setUp()
    await userEvent.click(button())
    await userEvent.keyboard('a')
    expect(item('Archive')).toHaveFocus()
    expect(item('Archive')).toHaveAttribute('aria-disabled', 'true')
    await userEvent.keyboard('{Enter}')
    await userEvent.click(item('Archive'))
    expect(onSelect).not.toHaveBeenCalled()
    expect(screen.getByRole('menu')).toBeInTheDocument()
  })

  it('closes on Escape and gives the keyboard back', async () => {
    setUp()
    await userEvent.click(button())
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(button()).toHaveFocus()
  })

  it('closes on a press outside, which does not reach the button under it', async () => {
    const { onOther } = setUp()
    await userEvent.click(button())
    await userEvent.click(screen.getByRole('button', { name: 'Under it' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onOther).not.toHaveBeenCalled()
    expect(button()).toHaveFocus()

    await userEvent.click(screen.getByRole('button', { name: 'Under it' }))
    expect(onOther).toHaveBeenCalledTimes(1)
  })

  it('closes on a press on a disabled button, which never becomes a click, and lets the next press through', async () => {
    const onOther = vi.fn()
    render(
      <>
        <Menu label="More for Website refresh" items={projectItems()} />
        <button type="button" disabled>
          Save
        </button>
        <button type="button" onClick={onOther}>
          Cancel
        </button>
      </>,
    )
    await userEvent.click(button())
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Save' }))
    fireEvent.pointerUp(screen.getByRole('button', { name: 'Save' }))
    expect(screen.queryByRole('menu')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onOther).toHaveBeenCalledTimes(1)
  })

  it('keeps the late click of a finger from the page, but not one that comes long after', async () => {
    const { onOther } = setUp()
    const other = screen.getByRole('button', { name: 'Under it' })
    vi.useFakeTimers()
    fireEvent.click(button())
    fireEvent.pointerDown(other)
    fireEvent.pointerUp(other)
    vi.advanceTimersByTime(300)
    fireEvent.click(other)
    expect(onOther).not.toHaveBeenCalled()

    fireEvent.click(button())
    fireEvent.pointerDown(other)
    fireEvent.pointerUp(other)
    vi.advanceTimersByTime(501)
    fireEvent.click(other)
    expect(onOther).toHaveBeenCalledTimes(1)
  })

  it('closes on a press with the middle button, which then opens no link', async () => {
    setUp()
    const other = screen.getByRole('button', { name: 'Under it' })
    await userEvent.click(button())
    fireEvent.pointerDown(other, { button: 1 })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(fireEvent(other, new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }))).toBe(false)
  })

  it('closes on a right press, and leaves the menu of the browser alone', async () => {
    setUp()
    const other = screen.getByRole('button', { name: 'Under it' })
    await userEvent.click(button())
    fireEvent.pointerDown(other, { button: 2 })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(fireEvent.contextMenu(other)).toBe(true)
  })

  it('closes on the click of a screen reader, which has no press before it', async () => {
    const { onOther } = setUp()
    await userEvent.click(button())
    fireEvent.click(screen.getByRole('button', { name: 'Under it' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onOther).not.toHaveBeenCalled()
  })

  it('does not let a press on its own button move the keyboard, as Safari would take it away and open the menu again', async () => {
    setUp()
    expect(fireEvent.mouseDown(button())).toBe(true)
    await userEvent.click(button())
    expect(fireEvent.mouseDown(button())).toBe(false)
    expect(item('Edit')).toHaveFocus()
    fireEvent.click(button())
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('moves when the keyboard of a phone takes a part of the window', () => {
    const sight = Object.assign(new EventTarget(), { scale: 1, offsetTop: 0, height: 700 })
    vi.stubGlobal('visualViewport', sight)
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(700)
    setUp()
    vi.spyOn(button(), 'getBoundingClientRect').mockReturnValue({ left: 300, right: 338, top: 400, bottom: 438, width: 38 } as DOMRect)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(180)
    fireEvent.click(button())
    expect(screen.getByRole('menu')).toHaveStyle({ top: '442px', bottom: 'auto' })
    sight.height = 450
    act(() => void sight.dispatchEvent(new Event('resize')))
    expect(screen.getByRole('menu')).toHaveStyle({ top: 'auto', bottom: '304px' })
  })

  it('closes on a press on the veil of a sheet, and leaves the sheet open', async () => {
    const onClose = vi.fn()
    render(
      <Modal label="Sheet" onClose={onClose}>
        <Menu label="More for Website refresh" items={projectItems()} />
      </Modal>,
    )
    await userEvent.click(button())
    await userEvent.click(screen.getByRole('dialog').previousElementSibling as HTMLElement)
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('closes on Tab and moves on to what comes after the button', async () => {
    setUp()
    await userEvent.click(button())
    await userEvent.tab()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByRole('button', { name: 'Under it' })).toHaveFocus()
  })

  it('closes on Tab before the sheet around it decides where Tab goes, so that the keyboard stays in the sheet', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (this: HTMLElement) {
      return this.parentElement
    })
    render(
      <Modal label="Sheet" onClose={() => {}}>
        <button type="button">First</button>
        <Menu label="More for Website refresh" items={projectItems()} />
      </Modal>,
    )
    await userEvent.click(button())
    expect(item('Edit')).toHaveFocus()
    await userEvent.tab()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus()
  })

  it('closes when the page scrolls or the window changes size, and not when the menu itself scrolls', async () => {
    setUp()
    await userEvent.click(button())
    fireEvent.scroll(screen.getByRole('menu'))
    expect(screen.getByRole('menu')).toBeInTheDocument()
    fireEvent.scroll(document)
    expect(screen.queryByRole('menu')).toBeNull()

    await userEvent.click(button())
    fireEvent(window, new Event('resize'))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('is the only one open', async () => {
    render(
      <>
        <Menu label="First" items={projectItems()} />
        <Menu label="Second" items={projectItems()} />
      </>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'First' }))
    screen.getByRole('button', { name: 'Second' }).focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(screen.getAllByRole('menu')).toHaveLength(1)
    expect(screen.getByRole('menu')).toHaveAccessibleName('Second')
  })

  it('can hang on another button', async () => {
    const onSelect = vi.fn()
    render(<Menu label="Actions for the invoice" items={projectItems(onSelect)} trigger={(props) => <Pill {...props}>Actions</Pill>} />)
    const own = screen.getByRole('button', { name: 'Actions' })
    expect(own).toHaveAttribute('aria-haspopup', 'menu')
    await userEvent.click(own)
    expect(screen.getByRole('menu')).toHaveAccessibleName('Actions for the invoice')
    await userEvent.keyboard('{Enter}')
    expect(onSelect).toHaveBeenCalledWith('edit')
    expect(own).toHaveFocus()
  })

  it('is small unless told otherwise', () => {
    const { rerender } = render(<Menu label="More" items={projectItems()} />)
    expect(screen.getByRole('button')).toHaveClass('size-[38px]')
    rerender(<Menu label="More" items={projectItems()} size="regular" />)
    expect(screen.getByRole('button')).toHaveClass('size-[50px]')
  })

  it('is drawn above the page by the browser where the browser can', async () => {
    const show = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'showPopover', { configurable: true, value: show })
    try {
      setUp()
      fireEvent.click(button())
      expect(show).toHaveBeenCalled()
      expect(document.querySelector('[role="menu"]')).toHaveAttribute('popover', 'manual')
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, 'showPopover')
    }
  })
})

describe('placeBy', () => {
  const view = { width: 1000, height: 600 }
  const box = { width: 210, height: 180 }

  /** Describes a control 38 pixels high and as wide as asked, by its right edge and its top. */
  function control(right: number, top: number, width = 38) {
    return { left: right - width, right, top, bottom: top + 38, width }
  }

  it('hangs a menu 4 pixels under its button with the right edges in line', () => {
    expect(placeBy(control(900, 100), box, view, 'end')).toEqual({ left: 690, top: 142, maxHeight: 450 })
  })

  it('opens upward when there is no room below', () => {
    expect(placeBy(control(900, 500), box, view, 'end')).toEqual({ left: 690, bottom: 104, maxHeight: 488 })
  })

  it('takes the side with the most room when it fits on neither', () => {
    expect(placeBy(control(900, 100), { width: 210, height: 900 }, view, 'end')).toHaveProperty('top', 142)
    expect(placeBy(control(900, 400), { width: 210, height: 900 }, view, 'end')).toMatchObject({ bottom: 204, maxHeight: 388 })
  })

  it('stays 8 pixels inside the window on both sides', () => {
    expect(placeBy(control(60, 100), box, view, 'end').left).toBe(8)
    expect(placeBy(control(998, 100), box, view, 'end').left).toBe(782)
  })

  it('counts only the part of the window that can be seen', () => {
    const seen = { top: 50, bottom: 350 }
    expect(placeBy(control(900, 250), box, { ...view, seen }, 'end')).toEqual({ left: 690, bottom: 354, maxHeight: 188 })
    expect(placeBy(control(900, 60), box, { ...view, seen }, 'end')).toEqual({ left: 690, top: 102, maxHeight: 240 })
  })

  it('makes a list as wide as its value', () => {
    expect(placeBy(control(700, 100, 500), { width: 90, height: 180 }, view, 'fill')).toEqual({ left: 200, width: 500, top: 142, maxHeight: 450 })
  })
})

describe('keepInView', () => {
  /** Returns a list 100 pixels high that is scrolled, and a row in it. */
  function list(scrollTop: number, offsetTop: number) {
    const box = document.createElement('div')
    Object.defineProperty(box, 'clientHeight', { value: 100 })
    box.scrollTop = scrollTop
    const row = document.createElement('div')
    Object.defineProperty(row, 'offsetTop', { value: offsetTop })
    Object.defineProperty(row, 'offsetHeight', { value: 44 })
    return { box, row }
  }

  it.each([
    [0, 88, 32],
    [200, 88, 88],
    [50, 88, 50],
  ])('scrolls a list at %d just enough to show a row at %d', (from, at, to) => {
    const { box, row } = list(from, at)
    keepInView(box, row)
    expect(box.scrollTop).toBe(to)
  })

  it('does nothing without a list or a row', () => {
    const { box } = list(10, 0)
    keepInView(box, undefined)
    keepInView(null, box)
    expect(box.scrollTop).toBe(10)
  })
})

describe('nextByLetter', () => {
  it('starts after the current one, goes around, and does not mind accents or capitals', () => {
    const names = ['Austria', 'Ägypten', 'Brazil']
    expect(nextByLetter(names, -1, 'a')).toBe(0)
    expect(nextByLetter(names, 0, 'A')).toBe(1)
    expect(nextByLetter(names, 1, 'a')).toBe(0)
    expect(nextByLetter(names, 2, 'b')).toBe(2)
    expect(nextByLetter(names, 0, 'x')).toBe(-1)
    expect(nextByLetter([], -1, 'a')).toBe(-1)
  })
})
