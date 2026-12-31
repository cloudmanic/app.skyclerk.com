//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../../test/render'
import { mockServer, page } from '../../test/server'
import { LedgerScreen } from './LedgerScreen'
import { API, ledgerRoutes, rawEntry } from './testing'

const THREE = [rawEntry(1, { amount: 250, day: [2026, 12, 22], name: 'Acme' }), rawEntry(2, { amount: -84.12, day: [2026, 12, 14], name: 'Home Depot', labels: [{ id: 4, name: 'Shop' }] }), rawEntry(3, { amount: -10, day: [2026, 11, 30], name: 'Bluebird' })]

/** The pretend server of these tests: three entries, and a contact for any search. */
function startServer() {
  return mockServer(ledgerRoutes(THREE, { [`GET ${API}/contacts`]: page([{ id: 501, name: 'Acme' }]) }))
}

/** Draws the ledger at an address. The route also takes an entry's address, as the app's does. */
function renderLedger(route = '/ledger', shell = {}) {
  return renderScreen(<LedgerScreen />, { route, path: '/ledger/*', shell })
}

/** Returns the queries of the list requests so far. */
function listQueries(server: ReturnType<typeof mockServer>) {
  return server.calls(`GET ${API}/ledger`).map((call) => call.query)
}

describe('LedgerScreen: the address is the filter', () => {
  it('reads every filter from the address and shows it', async () => {
    const server = startServer()
    renderLedger('/ledger?type=expense&search=Acme&category=9&labels=4,7&year=2026')
    await screen.findByTestId('entry-2')
    expect(listQueries(server)[0]).toEqual({ page: '1', type: 'expense', search: 'Acme', category_id: '9', label_ids: '4,7', start_date: '2026-01-01', end_date: '2027-01-01' })
    expect(screen.getByRole('tab', { name: 'Expenses' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('searchbox')).toHaveValue('Acme')
    expect(screen.getByTestId('open-filters')).toHaveTextContent('Filter · 4')
    for (const chip of ['“Acme”', 'Supplies', 'Shop', 'Travel', '2026']) expect(await screen.findByRole('button', { name: `Remove filter ${chip}` })).toBeInTheDocument()
  })

  it('reads a range of days from the address', async () => {
    const server = startServer()
    renderLedger('/ledger?from=2026-01-01&to=2026-03-31')
    await screen.findByTestId('entry-1')
    expect(listQueries(server)[0]).toEqual({ page: '1', start_date: '2026-01-01', end_date: '2026-04-01' })
    expect(screen.getByRole('button', { name: 'Remove filter Jan 1 – Mar 31, 2026' })).toBeInTheDocument()
  })

  it('ignores what makes no sense in the address', async () => {
    const server = startServer()
    renderLedger('/ledger?type=both&category=abc&labels=x&year=26&from=yesterday')
    await screen.findByTestId('entry-1')
    expect(listQueries(server)[0]).toEqual({ page: '1' })
    expect(screen.queryByTestId('filter-chips')).not.toBeInTheDocument()
  })

  it('writes the tab into the address and asks the server again', async () => {
    const server = startServer()
    const { user, location } = renderLedger()
    await screen.findByTestId('entry-1')
    await user.click(screen.getByRole('tab', { name: 'Income' }))
    expect(location()).toBe('/ledger?type=income')
    await waitFor(() => expect(listQueries(server).at(-1)).toEqual({ page: '1', type: 'income' }))
    await user.click(screen.getByRole('tab', { name: 'All' }))
    expect(location()).toBe('/ledger')
  })

  it('lets go of a category when the tab goes to the other side of the books', async () => {
    startServer()
    const { user, location } = renderLedger('/ledger?type=income&category=3&year=2026')
    await screen.findByTestId('entry-1')
    await user.click(screen.getByRole('tab', { name: 'Expenses' }))
    expect(location()).toBe('/ledger?type=expense&year=2026')
  })

  it('writes the choices of the filter sheet into the address', async () => {
    const server = startServer()
    const { user, location } = renderLedger('/ledger?type=expense')
    await screen.findByTestId('entry-1')
    await user.click(screen.getByTestId('open-filters'))
    await user.click(await screen.findByRole('radio', { name: /^Supplies/ }))
    await user.click(screen.getByRole('checkbox', { name: /^Travel/ }))
    await user.click(screen.getByRole('checkbox', { name: /^Shop/ }))
    await user.click(screen.getByRole('radio', { name: /^2025/ }))
    await user.click(screen.getByTestId('filter-apply'))
    expect(location()).toBe('/ledger?type=expense&category=9&labels=4%2C7&year=2025')
    await waitFor(() => expect(listQueries(server).at(-1)).toEqual({ page: '1', type: 'expense', category_id: '9', label_ids: '4,7', start_date: '2025-01-01', end_date: '2026-01-01' }))
  })

  it('writes a range of days from the filter sheet into the address', async () => {
    startServer()
    const { user, location } = renderLedger()
    await screen.findByTestId('entry-1')
    await user.click(screen.getByTestId('open-filters'))
    fireEvent.change(await screen.findByLabelText('From'), { target: { value: '2026-01-01' } })
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-03-31' } })
    await user.click(screen.getByTestId('filter-apply'))
    expect(location()).toBe('/ledger?from=2026-01-01&to=2026-03-31')
  })

  it('takes one filter off at its chip, and all of them at "Clear all"', async () => {
    startServer()
    const { user, location } = renderLedger('/ledger?type=expense&search=Acme&category=9&labels=4&year=2026')
    await user.click(await screen.findByRole('button', { name: 'Remove filter Supplies' }))
    expect(location()).toBe('/ledger?type=expense&search=Acme&labels=4&year=2026')
    await user.click(screen.getByTestId('clear-filters'))
    expect(location()).toBe('/ledger?type=expense')
    expect(screen.getByRole('searchbox')).toHaveValue('')
  })
})

describe('LedgerScreen: search', () => {
  it('searches once after the typing stops, and puts the search in the address', async () => {
    const server = startServer()
    const { user, location } = renderLedger()
    await screen.findByTestId('entry-1')
    await user.type(screen.getByRole('searchbox'), 'Acme')
    await waitFor(() => expect(location()).toBe('/ledger?search=Acme'))
    await waitFor(() => expect(listQueries(server).at(-1)).toEqual({ page: '1', search: 'Acme' }))
    // Not one request went out for "A", "Ac" or "Acm".
    expect(listQueries(server).filter((query) => query.search !== undefined).map((query) => query.search)).toEqual(['Acme'])
    expect(screen.getByRole('searchbox')).toHaveValue('Acme')
  })

  it('goes back to every entry when the search is cleared', async () => {
    startServer()
    const { user, location } = renderLedger('/ledger?search=Acme&type=income')
    await screen.findByTestId('entry-1')
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    await waitFor(() => expect(location()).toBe('/ledger?type=income'))
  })
})

describe('LedgerScreen: adding from a link', () => {
  it('opens the editor for income and takes the word out of the address', async () => {
    startServer()
    const addEntry = vi.fn()
    const { location } = renderLedger('/ledger?add=income', { addEntry })
    await waitFor(() => expect(location()).toBe('/ledger'))
    expect(addEntry).toHaveBeenCalledTimes(1)
    expect(addEntry).toHaveBeenCalledWith('income')
  })

  it('opens the editor for an expense and keeps the filters', async () => {
    startServer()
    const addEntry = vi.fn()
    const { location } = renderLedger('/ledger?type=expense&add=expense&year=2026', { addEntry })
    await waitFor(() => expect(location()).toBe('/ledger?type=expense&year=2026'))
    expect(addEntry).toHaveBeenCalledTimes(1)
    expect(addEntry).toHaveBeenCalledWith('expense')
  })

  it('opens nothing for a word it does not know, and still cleans the address', async () => {
    startServer()
    const addEntry = vi.fn()
    const { location } = renderLedger('/ledger?add=transfer', { addEntry })
    await waitFor(() => expect(location()).toBe('/ledger'))
    expect(addEntry).not.toHaveBeenCalled()
  })
})

describe('LedgerScreen: an open entry', () => {
  it('has no pane and shows the list while no entry is open', async () => {
    startServer()
    renderLedger()
    await screen.findByTestId('entry-1')
    expect(screen.queryByTestId('ledger-pane')).not.toBeInTheDocument()
    expect(screen.getByTestId('ledger-list')).not.toHaveClass('hidden')
    expect(document.title).toBe('Skyclerk | Ledger')
  })

  it('puts the entry beside the list on a wide window and in its place on a phone', async () => {
    startServer()
    renderLedger('/ledger/2?type=expense')
    expect(await screen.findByTestId('entry-2')).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('complementary', { name: 'Entry' })).toBeInTheDocument()
    // The list is taken away by CSS below the wide width, and kept from it up.
    expect(screen.getByTestId('ledger-list')).toHaveClass('hidden', 'lg:block')
  })

  it('opens an entry from its row and keeps the filters in the address', async () => {
    startServer()
    const { user, location } = renderLedger('/ledger?type=expense')
    await user.click(await screen.findByTestId('entry-3'))
    expect(location()).toBe('/ledger/3?type=expense')
    expect(await screen.findByTestId('ledger-pane')).toBeInTheDocument()
  })

  it('changes the filter without closing the entry', async () => {
    startServer()
    const { user, location } = renderLedger('/ledger/2')
    await screen.findByTestId('entry-2')
    await user.click(screen.getByRole('tab', { name: 'Expenses' }))
    expect(location()).toBe('/ledger/2?type=expense')
  })

  it('names the tab after the ledger again when the entry closes', async () => {
    startServer()
    const { router } = renderLedger('/ledger/2')
    await screen.findByTestId('entry-2')
    document.title = 'Skyclerk | Money out'
    await router.navigate('/ledger')
    await waitFor(() => expect(document.title).toBe('Skyclerk | Ledger'))
  })
})
