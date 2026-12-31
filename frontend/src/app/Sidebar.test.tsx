//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Me } from '../api/types'
import { getSession, signIn } from '../lib/session'
import { renderScreen, TEST_ACCOUNT, TEST_ME } from '../test/render'
import { json, mockServer } from '../test/server'
import { Sidebar } from './Sidebar'

/** A second business the test person can open. */
const SECOND = { id: 2, name: 'Second Account LLC', owner_id: 99, locale: 'en-US', currency: 'USD', starred: false }

/** The test person with two businesses. */
const ME_WITH_TWO: Me = { ...TEST_ME, accounts: [TEST_ACCOUNT, SECOND] }

/** Draws the sidebar at an address for a person, inside a frame whose actions the test can watch. */
function renderSidebar({ me = TEST_ME, route = '/' }: { me?: Me; route?: string } = {}) {
  const shell = { addEntry: vi.fn(), snapReceipt: vi.fn() }
  mockServer({ 'GET /oauth/me': json(me) })
  return { ...renderScreen(<Sidebar className="for-the-test" />, { route, path: '*', shell }), shell }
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

  it('lists the four places and links each to its first screen', () => {
    renderSidebar()
    const links = within(screen.getByRole('list')).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual(['Dashboard', 'Ledger', 'Snap!Clerk', 'More'])
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/', '/ledger', '/snapclerk', '/more'])
  })

  it.each([
    ['/', 'Dashboard'],
    ['/reports', 'Dashboard'],
    ['/ledger/12', 'Ledger'],
    ['/snapclerk', 'Snap!Clerk'],
    ['/settings/contacts', 'More'],
  ])('marks the place %s belongs to as the current one', (route, title) => {
    renderSidebar({ route })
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
      mockServer({ 'GET /oauth/me': json(ME_WITH_TWO) })
      const { user } = renderScreen(<Sidebar />, { path: '*', signedIn: false })
      await user.click(await screen.findByRole('button', { name: 'Account: Skyclerk. Switch account' }))
      expect(screen.getAllByRole('radio').map((row) => row.getAttribute('aria-checked'))).toEqual(['false', 'false'])
    })
  })
})
