//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../test/render'
import { Screen, ScreenEnvProvider, Sheet, useCloseSheet } from './screen'

describe('Screen on the page', () => {
  it('names the browser tab after the screen', () => {
    renderScreen(<Screen title="Ledger" />)
    expect(document.title).toBe('Skyclerk | Ledger')
  })

  it('follows the title when it changes', async () => {
    /** A screen whose title changes at the press of a button. */
    function Changing() {
      const [title, setTitle] = useState('Contact')
      return (
        <Screen title={title}>
          <button type="button" onClick={() => setTitle('Hilltop Bakery')}>
            Load
          </button>
        </Screen>
      )
    }
    const { user } = renderScreen(<Changing />)
    expect(document.title).toBe('Skyclerk | Contact')
    await user.click(screen.getByRole('button', { name: 'Load' }))
    expect(document.title).toBe('Skyclerk | Hilltop Bakery')
  })

  it('shows the headline as the one top heading, named by the plain title', () => {
    renderScreen(<Screen title="Ledger" headline="Every dollar, line by line." />)
    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings).toHaveLength(1)
    expect(headings[0]).toHaveAccessibleName('Ledger')
    expect(headings[0]).toHaveTextContent('Every dollar, line by line.')
    expect(screen.getByTestId('screen-title')).toBe(headings[0])
  })

  it.each([
    [false, 'max-w-[560px]'],
    [true, 'lg:max-w-[560px]'],
  ])('can let the buttons at the foot take the whole width while the page is narrow: %s', (fills, limit) => {
    renderScreen(<Screen title="Profile" bottomFills={fills} bottom={<button type="button">Save</button>} />)
    expect(screen.getByRole('button', { name: 'Save' }).parentElement?.className.split(' ')).toContain(limit)
  })

  it('uses the title as the headline when there is none', () => {
    renderScreen(<Screen title="Support" />)
    expect(screen.getByRole('heading', { level: 1, name: 'Support' })).toHaveTextContent('Support')
  })

  it('keeps a top heading for screen readers when the hero brings its own headline', () => {
    renderScreen(<Screen title="Dashboard" headline="Not shown" hidesHeadline hero={<p>Good morning, Jane.</p>} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Dashboard')
    expect(screen.queryByText('Not shown')).toBeNull()
    expect(screen.queryByTestId('screen-title')).toBeNull()
    expect(screen.getByText('Good morning, Jane.')).toBeInTheDocument()
  })

  it('draws the hero, the page, the quiet words and the buttons at the foot', () => {
    renderScreen(
      <Screen title="Ledger" trailing="32 entries" hero={<p>Hero figure</p>} bottom={<button type="button">Add entry</button>}>
        <p>The list</p>
      </Screen>,
    )
    expect(screen.getByText('32 entries')).toBeInTheDocument()
    expect(screen.getByText('The list')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add entry' })).toBeInTheDocument()
    // The hero stands in the dark header with the headline; the page stands under it.
    const header = screen.getByRole('banner')
    expect(within(header).getByText('Hero figure')).toBeInTheDocument()
    expect(within(header).getByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(within(header).queryByText('The list')).toBeNull()
    expect(within(header).queryByRole('button', { name: 'Add entry' })).toBeNull()
  })

  it('has no Back on the first screen of a place', () => {
    renderScreen(<Screen title="Ledger" />)
    expect(screen.queryByTestId('back')).toBeNull()
  })

  it('links Back to the screen it is told', async () => {
    const { user, location } = renderScreen(<Screen title="Contact" back="/settings/contacts?search=acme" />, { route: '/settings/contacts/5' })
    const back = screen.getByRole('link', { name: 'Back' })
    expect(back).toHaveAttribute('href', '/settings/contacts?search=acme')
    await user.click(back)
    expect(location()).toBe('/settings/contacts?search=acme')
  })

  it('writes the word it is given on Back', () => {
    renderScreen(<Screen title="Contact" back="/settings/contacts" backLabel="Contacts" />)
    expect(screen.getByRole('link', { name: 'Contacts' })).toHaveAttribute('data-testid', 'back')
  })

  it('goes one step back in the history when Back has nowhere of its own to go', async () => {
    const { user, router, location } = renderScreen(<p>The list</p>, { route: '/ledger?type=income', routes: [{ path: '/ledger/:id', element: <Screen title="Entry" back /> }] })
    await act(() => router.navigate('/ledger/5'))
    expect(location()).toBe('/ledger/5')
    const back = screen.getByRole('button', { name: 'Back' })
    expect(screen.queryByRole('link', { name: 'Back' })).toBeNull()
    await user.click(back)
    expect(location()).toBe('/ledger?type=income')
    expect(screen.getByText('The list')).toBeInTheDocument()
  })

  it.each([
    ['a screen of its own', '/more', 'link'],
    ['one step back in the history', true, 'button'],
  ] as const)('can keep Back to %s off a window that has the sidebar', (_where, back, role) => {
    /** Says whether Back is taken away from a wide window. */
    const isHiddenWide = (backOnlyNarrow: boolean) => {
      const { unmount } = renderScreen(<Screen title="Time" back={back} backOnlyNarrow={backOnlyNarrow} />)
      const classes = screen.getByRole(role, { name: 'Back' }).className.split(' ')
      unmount()
      return classes.includes('lg:hidden')
    }
    expect(isHiddenWide(true)).toBe(true)
    expect(isHiddenWide(false)).toBe(false)
  })

  it('names the open business where a first screen has no Back', () => {
    renderScreen(
      <ScreenEnvProvider businessName="Hilltop Bakery">
        <Screen title="Ledger" />
      </ScreenEnvProvider>,
    )
    expect(screen.getByText('Hilltop Bakery')).toBeInTheDocument()
  })

  it('shows Back in place of the business name on a screen further in', () => {
    renderScreen(
      <ScreenEnvProvider businessName="Hilltop Bakery">
        <Screen title="Entry" back="/ledger" />
      </ScreenEnvProvider>,
    )
    expect(screen.queryByText('Hilltop Bakery')).toBeNull()
    expect(screen.getByRole('link', { name: 'Back' })).toBeInTheDocument()
  })

  it('hides the business name on a wide screen only where a sidebar already shows it', () => {
    /** Returns the classes of the business name as a screen draws it. */
    const nameClasses = (namesAlways: boolean) => {
      const { unmount } = renderScreen(
        <ScreenEnvProvider businessName="Hilltop Bakery" namesAlways={namesAlways}>
          <Screen title="Sign in" />
        </ScreenEnvProvider>,
      )
      const classes = screen.getByText('Hilltop Bakery').className
      unmount()
      return classes
    }
    expect(nameClasses(false)).toContain('lg:hidden')
    expect(nameClasses(true)).not.toContain('lg:hidden')
  })

  it.each(['top', 'side'] as const)('draws every part with the hero at the %s', (placement) => {
    renderScreen(
      <Screen title="Entry" headline="What was it?" placement={placement} width="form" back="/ledger" trailing="Dec 29" hero={<p>Hero figure</p>} bottom={<button type="button">Save entry</button>}>
        <p>The form</p>
      </Screen>,
    )
    const header = screen.getByRole('banner')
    expect(within(header).getByRole('heading', { level: 1, name: 'Entry' })).toHaveTextContent('What was it?')
    expect(within(header).getByText('Hero figure')).toBeInTheDocument()
    expect(within(header).getByRole('link', { name: 'Back' })).toBeInTheDocument()
    expect(within(header).getByText('Dec 29')).toBeInTheDocument()
    expect(within(header).queryByText('The form')).toBeNull()
    expect(screen.getByText('The form')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save entry' })).toBeInTheDocument()
  })

  it.each(['top', 'side'] as const)('has no foot when there are no buttons for it, with the hero at the %s', (placement) => {
    renderScreen(
      <Screen title="Entry" placement={placement}>
        <p>The form</p>
      </Screen>,
    )
    expect(screen.getByText('The form')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('gives the yellow hero a surface of its own', () => {
    /** Returns the classes of the hero as a screen of this tone draws it. */
    const surface = (tone?: 'hero' | 'sun') => {
      const { unmount } = renderScreen(<Screen title="Snap!Clerk" tone={tone} />)
      const classes = screen.getByRole('banner').className
      unmount()
      return classes
    }
    expect(surface()).toBe(surface('hero'))
    expect(surface('sun')).not.toBe(surface('hero'))
  })

  it('knows it is not in a sheet', () => {
    let close: (() => void) | undefined = () => {}
    /** Reads the way to close the sheet it is in. */
    function Probe() {
      close = useCloseSheet()
      return null
    }
    renderScreen(
      <Screen title="Ledger">
        <Probe />
      </Screen>,
    )
    expect(close).toBeUndefined()
  })
})

describe('Sheet', () => {
  it('is a named dialog with the screen inside it', () => {
    renderScreen(
      <Sheet label="Add an entry" onClose={() => {}}>
        <Screen title="New income" headline="What came in?">
          <p>The form</p>
        </Screen>
      </Sheet>,
    )
    const dialog = screen.getByRole('dialog', { name: 'Add an entry' })
    expect(within(dialog).getByRole('heading', { level: 1, name: 'New income' })).toHaveTextContent('What came in?')
    expect(within(dialog).getByText('The form')).toBeInTheDocument()
  })

  it('leaves the browser tab named after the page under it', () => {
    renderScreen(
      <Screen title="Ledger">
        <Sheet label="Add an entry" onClose={() => {}}>
          <Screen title="New income" />
        </Sheet>
      </Screen>,
    )
    expect(document.title).toBe('Skyclerk | Ledger')
  })

  it('says Close at the top when it has nothing to save, and closes on it', async () => {
    const onClose = vi.fn()
    const { user } = renderScreen(
      <Sheet label="Filters" onClose={onClose}>
        <Screen title="Filters" />
      </Sheet>,
    )
    const close = screen.getByRole('button', { name: 'Close' })
    expect(close).toHaveAttribute('data-testid', 'close')
    await user.click(close)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('says Cancel at the top when it has buttons at its foot', async () => {
    const onClose = vi.fn()
    const { user } = renderScreen(
      <Sheet label="Add an entry" onClose={onClose}>
        <Screen title="New income" bottom={<button type="button">Save entry</button>} />
      </Sheet>,
    )
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Save entry' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closes on Escape and on a click beside it', async () => {
    const onClose = vi.fn()
    const { user } = renderScreen(
      <Sheet label="Filters" onClose={onClose}>
        <Screen title="Filters" />
      </Sheet>,
    )
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('dialog').previousElementSibling as HTMLElement)
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('has Close and no Back, because a sheet is left by closing it', () => {
    renderScreen(
      <Sheet label="Entry" onClose={() => {}}>
        <Screen title="Entry" back="/ledger" />
      </Sheet>,
    )
    expect(screen.queryByTestId('back')).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument()
  })

  it('does not name the business, which the page under it already does', () => {
    renderScreen(
      <ScreenEnvProvider businessName="Hilltop Bakery">
        <Sheet label="Filters" onClose={() => {}}>
          <Screen title="Filters" />
        </Sheet>
      </ScreenEnvProvider>,
    )
    expect(screen.queryByText('Hilltop Bakery')).toBeNull()
  })

  it('draws the quiet words, the hero, the page and the foot', () => {
    renderScreen(
      <Sheet label="Add an entry" onClose={() => {}}>
        <Screen title="New expense" tone="sun" trailing="Step 1 of 2" hero={<p>Hero figure</p>} bottom={<button type="button">Save entry</button>}>
          <p>The form</p>
        </Screen>
      </Sheet>,
    )
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Step 1 of 2')).toBeInTheDocument()
    expect(within(dialog).getByText('Hero figure')).toBeInTheDocument()
    expect(within(dialog).getByText('The form')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Save entry' })).toBeInTheDocument()
  })

  it('keeps a top heading for screen readers when the headline is hidden', () => {
    renderScreen(
      <Sheet label="Receipt" onClose={() => {}}>
        <Screen title="Snap a receipt" headline="Not shown" hidesHeadline />
      </Sheet>,
    )
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Snap a receipt')
    expect(screen.queryByText('Not shown')).toBeNull()
  })

  it('lets anything inside it close it', async () => {
    const onClose = vi.fn()
    /** A button deep in a sheet that closes the sheet, as a row does after it is picked. */
    function Pick() {
      const close = useCloseSheet()
      return (
        <button type="button" onClick={close}>
          Pick this one
        </button>
      )
    }
    const { user } = renderScreen(
      <Sheet label="Contacts" onClose={onClose}>
        <Screen title="Contacts">
          <Pick />
        </Screen>
      </Sheet>,
    )
    await user.click(screen.getByRole('button', { name: 'Pick this one' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
