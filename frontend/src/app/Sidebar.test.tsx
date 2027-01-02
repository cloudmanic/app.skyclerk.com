//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { Me } from '../api/types'
import { getSession, signIn } from '../lib/session'
import { memberFixture } from '../api/testing'
import { renderScreen, TEST_ACCOUNT, TEST_ME } from '../test/render'
import { fail, json, mockServer, type Handler } from '../test/server'
import { Sidebar } from './Sidebar'
import { useLeaveGuard } from './useLeaveGuard'

/** A second business the test person can open. */
const SECOND = { id: 2, name: 'Second Account LLC', owner_id: 99, locale: 'en-US', currency: 'USD', starred: false }

/** The test person with two businesses. */
const ME_WITH_TWO: Me = { ...TEST_ME, accounts: [TEST_ACCOUNT, SECOND] }

/** The test person in somebody else's business. */
const GUEST: Me = { ...TEST_ME, accounts: [{ ...TEST_ACCOUNT, owner_id: 99 }] }

/**
 * Draws the sidebar at an address for a person, inside a frame whose actions the test can watch. In a business that
 * is not theirs the person is a member unless told otherwise.
 */
function renderSidebar({ me = TEST_ME, route = '/', members = json([memberFixture()]), screen }: { me?: Me; route?: string; members?: Handler; screen?: ReactNode } = {}) {
  const shell = { addEntry: vi.fn(), snapReceipt: vi.fn() }
  mockServer({ 'GET /oauth/me': json(me), 'GET /api/v3/1/members': members, 'GET /api/v3/2/members': members })
  return { ...renderScreen(<><Sidebar className="for-the-test" />{screen}</>, { route, path: '*', shell }), shell }
}

/** A form with something typed in it. */
function ChangedForm() {
  useLeaveGuard(true)
  return null
}

/** Returns the names of the places in the sidebar, in their order. */
function placesShown(): (string | null)[] {
  return within(screen.getByRole('list'))
    .getAllByRole('link')
    .map((link) => link.textContent)
}

describe('Sidebar', () => {
  it('is the main navigation', () => {
    renderSidebar()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(nav).toHaveAttribute('data-testid', 'sidebar')
    expect(nav).toHaveClass('for-the-test')
  })

  it('says "Skyclerk" until the business is known', async () => {
    renderSidebar()
    expect(screen.getByTestId('account-name')).toHaveTextContent('Skyclerk')
    expect(await screen.findByText('Hilltop Bakery')).toBeInTheDocument()
  })

  it('names the business and the person', async () => {
    renderSidebar()
    await waitFor(() => expect(screen.getByTestId('account-name')).toHaveTextContent('Hilltop Bakery'))
    expect(await screen.findByText('Jane Baker')).toBeInTheDocument()
  })

  it('shows a name the server stored escaped as it was typed', async () => {
    renderSidebar({ me: { ...TEST_ME, first_name: 'Conan', last_name: 'O&#39;Brien' } })
    expect(await screen.findByText("Conan O'Brien")).toBeInTheDocument()
  })

  it('offers no switch to someone with one business', async () => {
    renderSidebar()
    await screen.findByText('Hilltop Bakery')
    expect(screen.queryByTestId('account-switcher')).toBeNull()
  })

  it('lists the six places and links each to its first screen', async () => {
    renderSidebar()
    await screen.findByText('Invoices')
    const links = within(screen.getByRole('list')).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual(['Dashboard', 'Ledger', 'Time', 'Invoices', 'Snap!Clerk', 'More'])
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/', '/ledger', '/time', '/invoices', '/snapclerk', '/more'])
  })

  it('is walked through with Tab in the order on the screen', async () => {
    const { user } = renderSidebar()
    await screen.findByText('Invoices')
    for (const name of ['Dashboard', 'Ledger', 'Time', 'Invoices', 'Snap!Clerk', 'More']) {
      await user.tab()
      expect(screen.getByRole('link', { name })).toHaveFocus()
    }
  })

  it('shows Invoices to an admin', async () => {
    renderSidebar({ me: GUEST, members: json([memberFixture({ role: 'admin' })]) })
    expect(await screen.findByRole('link', { name: 'Invoices' })).toBeInTheDocument()
  })

  it('never shows Invoices to a member, also not before the role is known', async () => {
    let answer: (reply: ReturnType<typeof json>) => void = () => {}
    renderSidebar({ me: GUEST, members: () => new Promise((resolve) => (answer = resolve)) })
    await screen.findByText('Hilltop Bakery')
    const withoutInvoices = ['Dashboard', 'Ledger', 'Time', 'Snap!Clerk', 'More']
    expect(placesShown()).toEqual(withoutInvoices)
    await act(async () => answer(json([memberFixture()])))
    expect(placesShown()).toEqual(withoutInvoices)
  })

  it('does not show Invoices when the role could not be loaded', async () => {
    renderSidebar({ me: GUEST, members: fail('The server is being updated.', 503) })
    await screen.findByText('Hilltop Bakery')
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(screen.queryByRole('link', { name: 'Invoices' })).toBeNull()
  })

  it.each([
    ['/', 'Dashboard'],
    ['/reports', 'Dashboard'],
    ['/activity', 'Dashboard'],
    ['/ledger/12', 'Ledger'],
    ['/time', 'Time'],
    ['/projects', 'Time'],
    ['/projects/12', 'Time'],
    ['/invoices', 'Invoices'],
    ['/invoices/5', 'Invoices'],
    ['/snapclerk', 'Snap!Clerk'],
    ['/more', 'More'],
    ['/settings/clients', 'More'],
    ['/clients/12', 'More'],
    ['/support', 'More'],
  ])('marks the place %s belongs to as the current one', async (route, title) => {
    renderSidebar({ route })
    await screen.findByText('Invoices')
    const current = screen.getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page')
    expect(current.map((link) => link.textContent)).toEqual([title])
    // Only the current place stands on the highlighter.
    expect(screen.getAllByRole('link').filter((link) => link.querySelector('span[aria-hidden="true"]'))).toEqual(current)
  })

  it('goes to a place when it is pressed', async () => {
    const { user, location } = renderSidebar({ route: '/ledger/12' })
    await user.click(screen.getByRole('link', { name: 'More' }))
    expect(location()).toBe('/more')
  })

  it('starts a new income entry, a new expense entry or a receipt', async () => {
    const { user, shell } = renderSidebar()
    await user.click(screen.getByRole('button', { name: 'Add income' }))
    expect(shell.addEntry).toHaveBeenLastCalledWith('income')
    await user.click(screen.getByRole('button', { name: 'Add expense' }))
    expect(shell.addEntry).toHaveBeenLastCalledWith('expense')
    expect(shell.snapReceipt).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Snap a receipt' }))
    expect(shell.snapReceipt).toHaveBeenCalledTimes(1)
    expect(shell.addEntry).toHaveBeenCalledTimes(2)
  })

  describe('with more than one business', () => {
    it('shows the open business on a button that offers the switch', async () => {
      renderSidebar({ me: ME_WITH_TWO })
      const switcher = await screen.findByRole('button', { name: 'Account: Hilltop Bakery. Switch account' })
      expect(switcher).toHaveAttribute('data-testid', 'account-switcher')
      expect(switcher).toHaveTextContent('Hilltop Bakery')
      expect(screen.queryByTestId('account-name')).toBeNull()
    })

    it('lists the businesses with the open one marked', async () => {
      const { user } = renderSidebar({ me: ME_WITH_TWO })
      await user.click(await screen.findByTestId('account-switcher'))
      const dialog = screen.getByRole('dialog', { name: 'Switch account' })
      const rows = within(dialog).getAllByRole('radio')
      expect(rows.map((row) => row.textContent)).toEqual(['Hilltop Bakery', 'Second Account LLC'])
      expect(rows.map((row) => row.getAttribute('aria-checked'))).toEqual(['true', 'false'])
    })

    it('lists a starred business first and says that it is starred', async () => {
      const third = { ...SECOND, id: 3, name: 'Zed Farm', starred: true }
      const { user } = renderSidebar({ me: { ...TEST_ME, accounts: [TEST_ACCOUNT, SECOND, third] } })
      await user.click(await screen.findByTestId('account-switcher'))
      const rows = within(screen.getByRole('dialog', { name: 'Switch account' })).getAllByRole('radio')
      expect(rows.map((row) => row.textContent)).toEqual(['Zed FarmStarred', 'Hilltop Bakery', 'Second Account LLC'])
      expect(rows.map((row) => row.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false'])
    })

    it('opens the business that is picked', async () => {
      const { user } = renderSidebar({ me: ME_WITH_TWO })
      await user.click(await screen.findByTestId('account-switcher'))
      await user.click(screen.getByRole('radio', { name: 'Second Account LLC' }))
      await waitFor(() => expect(getSession().accountId).toBe(2))
      expect(await screen.findByRole('button', { name: 'Account: Second Account LLC. Switch account' })).toBeInTheDocument()
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(window.localStorage.getItem('account_id')).toBe('2')
    })

    it('asks first when a form has changes', async () => {
      const { user } = renderSidebar({ me: ME_WITH_TWO, screen: <ChangedForm /> })
      for (const [answer, opened] of [
        ['Keep editing', 1],
        ['Leave', 2],
      ] as const) {
        await user.click(await screen.findByTestId('account-switcher'))
        await user.click(screen.getByRole('radio', { name: 'Second Account LLC' }))
        expect(await screen.findByTestId('dialog-title')).toHaveTextContent('Leave without saving?')
        expect(getSession().accountId).toBe(1)
        await user.click(screen.getByRole('button', { name: answer }))
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
        await waitFor(() => expect(getSession().accountId).toBe(opened))
      }
    })

    it('changes nothing when the open business is picked again', async () => {
      const { user } = renderSidebar({ me: ME_WITH_TWO })
      await user.click(await screen.findByTestId('account-switcher'))
      const before = getSession()
      await user.click(screen.getByRole('radio', { name: 'Hilltop Bakery' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(getSession()).toBe(before)
    })

    it('changes nothing when the picker is cancelled or backed out of', async () => {
      const { user } = renderSidebar({ me: ME_WITH_TWO })
      await user.click(await screen.findByTestId('account-switcher'))
      await user.click(screen.getByTestId('picker-cancel'))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(getSession().accountId).toBe(1)

      await user.click(screen.getByTestId('account-switcher'))
      await user.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(getSession().accountId).toBe(1)
    })

    it('says "Skyclerk" and marks nothing when the stored business is not one of theirs', async () => {
      signIn({ token: 'test-token', userId: 7, accountId: 404 })
      mockServer({ 'GET /oauth/me': json(ME_WITH_TWO), 'GET /api/v3/404/members': fail('Account not found.', 404) })
      const { user } = renderScreen(<Sidebar />, { path: '*', signedIn: false })
      await user.click(await screen.findByRole('button', { name: 'Account: Skyclerk. Switch account' }))
      expect(screen.getAllByRole('radio').map((row) => row.getAttribute('aria-checked'))).toEqual(['false', 'false'])
    })
  })
})
