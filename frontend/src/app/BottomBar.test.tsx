//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../test/render'
import { BottomBar } from './BottomBar'

/** Draws the bar on a screen at an address. */
function renderBar(route = '/', openAddChooser = vi.fn()) {
  const rendered = renderScreen(<BottomBar className="for-the-test" />, { route, path: '*', shell: { openAddChooser } })
  return { ...rendered, openAddChooser }
}

describe('BottomBar', () => {
  it('is the main navigation, with the four places around Add', () => {
    renderBar()
    const bar = screen.getByRole('navigation', { name: 'Main' })
    expect(bar).toHaveAttribute('data-testid', 'bottom-bar')
    expect(bar).toHaveClass('for-the-test')
    expect([...bar.querySelectorAll('a, button')].map((item) => item.getAttribute('aria-label'))).toEqual(['Dashboard', 'Ledger', 'Add', 'Snap!Clerk', 'More'])
  })

  it('links each place to its first screen', () => {
    renderBar()
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('link', { name: 'Ledger' })).toHaveAttribute('href', '/ledger')
    expect(screen.getByRole('link', { name: 'Snap!Clerk' })).toHaveAttribute('href', '/snapclerk')
    expect(screen.getByRole('link', { name: 'More' })).toHaveAttribute('href', '/more')
  })

  it('writes the short name under each picture', () => {
    renderBar()
    for (const name of ['Dashboard', 'Ledger', 'Snap!Clerk', 'More']) {
      expect(within(screen.getByRole('link', { name })).getByText(name)).toBeInTheDocument()
    }
  })

  it.each([
    ['/', 'tab-dashboard'],
    ['/ledger', 'tab-ledger'],
    ['/snapclerk', 'tab-snapclerk'],
    ['/more', 'tab-more'],
    ['/settings/profile', 'tab-more'],
    ['/time', 'tab-more'],
    ['/projects', 'tab-more'],
    ['/invoices', 'tab-more'],
    ['/reports', 'tab-dashboard'],
  ])('marks the place %s belongs to as the current one', (route, tab) => {
    renderBar(route)
    const current = screen.getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page')
    expect(current).toHaveLength(1)
    expect(current[0]).toHaveAttribute('data-testid', tab)
  })

  it.each(['/time', '/projects', '/invoices'])('leads back to More from %s', async (route) => {
    const { user, location } = renderBar(route)
    await user.click(screen.getByTestId('tab-more'))
    expect(location()).toBe('/more')
  })

  it('goes to a place when its tab is pressed', async () => {
    const { user, location } = renderBar('/')
    await user.click(screen.getByTestId('tab-ledger'))
    expect(location()).toBe('/ledger')
  })

  it('asks what to add when the Add dot is pressed, and stays where it is', async () => {
    const { user, openAddChooser, location } = renderBar('/ledger')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(openAddChooser).toHaveBeenCalledTimes(1)
    expect(location()).toBe('/ledger')
  })
})
