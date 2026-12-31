//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { downloadCsv } from '../../lib/csv'
import { renderScreen } from '../../test/render'
import { fail, json, mockServer, NO_CONTENT, page, type Handler } from '../../test/server'
import { NO_FILTER, type FilterEdit, type LedgerFilter } from './filters'
import { LedgerList } from './LedgerList'
import { API, ledgerRoutes, paged, rawEntry } from './testing'

vi.mock('../../lib/csv', async (original) => ({ ...(await original<typeof import('../../lib/csv')>()), downloadCsv: vi.fn() }))

const THREE = [rawEntry(1, { amount: 250, day: [2026, 12, 22], name: 'Acme' }), rawEntry(2, { amount: -84.12, day: [2026, 12, 14], name: 'Home Depot' }), rawEntry(3, { amount: -10, day: [2026, 11, 30], name: 'Bluebird' })]

/** Thirty-two entries, one a day going back, as two pages of the server. */
const MANY = Array.from({ length: 32 }, (_, index) => rawEntry(100 + index, { amount: index % 2 ? 100 : -40, day: [2026, 12, 28 - (index % 27)], name: `Shop ${index + 1}` }))

/** Draws the list and returns the changes it asked for. */
function renderList(filter: LedgerFilter = NO_FILTER, openId: number | null = null, shell = {}) {
  const onFilter = vi.fn<(edit: FilterEdit) => void>()
  const view = renderScreen(<LedgerList filter={filter} onFilter={onFilter} openId={openId} />, { route: '/ledger', shell })
  /** Runs the last change the list asked for on its own filter. */
  const asked = () => {
    const edit = onFilter.mock.calls.at(-1)?.[0]
    if (!edit) throw new Error('The list asked for no change.')
    return edit(filter)
  }
  return { ...view, onFilter, asked }
}

/** A pretend ledger that forgets the entries that are deleted, as the real one does. */
function livingLedger(entries: Array<Record<string, unknown>>, refuses: number[] = []): Record<string, Handler> {
  let left = [...entries]
  const routes: Record<string, Handler> = { [`GET ${API}/ledger`]: () => page(left) }
  for (const entry of entries) {
    const id = entry.id as number
    routes[`DELETE ${API}/ledger/${id}`] = () => {
      if (refuses.includes(id)) return fail('This entry is locked.')
      left = left.filter((other) => other.id !== id)
      return NO_CONTENT
    }
  }
  return routes
}

beforeEach(() => vi.mocked(downloadCsv).mockClear())

describe('LedgerList: states', () => {
  it('shows a wait while the first entries load', () => {
    mockServer(ledgerRoutes([], { [`GET ${API}/ledger`]: () => new Promise(() => {}) }))
    renderList()
    expect(screen.getByRole('status', { name: 'Loading the ledger…' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Every dollar,line by line.')
  })

  it('shows why the ledger did not load, and loads it at a second try', async () => {
    const server = mockServer(ledgerRoutes([], { [`GET ${API}/ledger`]: fail('The server is having a bad day.', 500) }))
    const { user } = renderList()
    expect(await screen.findByRole('alert')).toHaveTextContent('The server is having a bad day.')
    server.on({ [`GET ${API}/ledger`]: page(THREE) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('entry-1')).toBeInTheDocument()
  })

  it('shows the first page of the book to a business with no entries, with both ways to start', async () => {
    mockServer(ledgerRoutes([]))
    const addEntry = vi.fn()
    const { user } = renderList(NO_FILTER, null, { addEntry })
    expect(await screen.findByText('Your books', { exact: false })).toBeInTheDocument()
    await user.click(screen.getByTestId('first-income'))
    await user.click(screen.getByTestId('first-expense'))
    expect(addEntry.mock.calls).toEqual([['income'], ['expense']])
  })

  it('says nothing matches when filters leave no entries, and offers to clear them', async () => {
    mockServer(ledgerRoutes([]))
    const { user, asked } = renderList({ ...NO_FILTER, type: 'income', year: 2019 })
    expect(await screen.findByText('Nothing matches')).toBeInTheDocument()
    expect(screen.queryByTestId('first-entry')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('empty-clear'))
    expect(asked()).toEqual(NO_FILTER)
  })

  it('draws the entries by month, counts them and adds them up itself when all are loaded', async () => {
    mockServer(ledgerRoutes(THREE, { [`GET ${API}/ledger-pl-summary`]: json({ income: 999, expense: -999, profit: 0 }) }))
    renderList()
    expect(await screen.findByTestId('entry-1')).toHaveTextContent('Acme')
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['December', 'November'])
    expect(screen.getByText('3 entries')).toBeInTheDocument()
    const totals = screen.getByTestId('ledger-totals')
    expect(within(totals).getByText('$250.00')).toBeInTheDocument()
    expect(within(totals).getByText('$94.12')).toBeInTheDocument()
    expect(within(totals).getByText('$155.88')).toBeInTheDocument()
    expect(screen.getByTestId('viewing')).toHaveTextContent('Viewing 1–3 of 3')
    expect(screen.queryByTestId('load-more')).not.toBeInTheDocument()
    expect(document.title).toBe('Skyclerk | Ledger')
  })

  it('marks the entry that is open beside the list', async () => {
    mockServer(ledgerRoutes(THREE))
    renderList(NO_FILTER, 2)
    expect(await screen.findByTestId('entry-2')).toHaveAttribute('aria-current', 'true')
  })
})

describe('LedgerList: what it asks the server', () => {
  it('asks for everything when nothing is narrowed', async () => {
    const server = mockServer(ledgerRoutes(THREE))
    renderList()
    await screen.findByTestId('entry-1')
    expect(server.calls(`GET ${API}/ledger`)[0].query).toEqual({ page: '1' })
    expect(server.calls(`GET ${API}/ledger-pl-summary`)[0].query).toEqual({})
    expect(server.calls(`GET ${API}/ledger-summary`)[0].query).toEqual({})
  })

  it('sends the type, the category, the labels and the year, with the day after the last day', async () => {
    const server = mockServer(ledgerRoutes([rawEntry(2, { labels: [{ id: 4, name: 'Shop' }] })]))
    renderList({ type: 'expense', search: '', categoryId: 9, labelIds: [4, 7], year: 2026, from: null, to: null })
    await screen.findByTestId('entry-2')
    const wanted = { type: 'expense', category_id: '9', label_ids: '4,7', start_date: '2026-01-01', end_date: '2027-01-01' }
    expect(server.calls(`GET ${API}/ledger`)[0].query).toEqual({ page: '1', ...wanted })
    await waitFor(() => expect(server.calls(`GET ${API}/ledger-pl-summary`)).toHaveLength(1))
    expect(server.calls(`GET ${API}/ledger-pl-summary`)[0].query).toEqual(wanted)
    // The filter lists follow the type; the totals also ask for every label, to see whether the picked ones are in use.
    expect(server.calls(`GET ${API}/ledger-summary`).map((call) => call.query)).toContainEqual({ type: 'expense' })
  })

  it('sends a search and a range of days', async () => {
    const server = mockServer(ledgerRoutes([rawEntry(2, { name: 'Home Depot' })], { [`GET ${API}/contacts`]: page([{ id: 502, name: 'Home Depot' }]) }))
    renderList({ ...NO_FILTER, search: 'depot', from: '2026-01-01', to: '2026-03-31' })
    await screen.findByTestId('entry-2')
    expect(server.calls(`GET ${API}/ledger`)[0].query).toEqual({ page: '1', search: 'depot', start_date: '2026-01-01', end_date: '2026-04-01' })
  })

  it('shows nothing, not everything, for a search the server would ignore', async () => {
    mockServer(ledgerRoutes(THREE, { [`GET ${API}/contacts`]: page([]) }))
    renderList({ ...NO_FILTER, search: 'zzz' })
    expect(await screen.findByText('Nothing matches')).toBeInTheDocument()
    expect(screen.queryByTestId('entry-1')).not.toBeInTheDocument()
  })
})

describe('LedgerList: tabs, filters and pages', () => {
  it('switches the side of the books from the tabs', async () => {
    mockServer(ledgerRoutes(THREE))
    const { user, asked } = renderList()
    await screen.findByTestId('entry-1')
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true')
    await user.click(screen.getByRole('tab', { name: 'Expenses' }))
    expect(asked()).toEqual({ ...NO_FILTER, type: 'expense' })
    await user.click(screen.getByRole('tab', { name: 'Income' }))
    expect(asked()).toEqual({ ...NO_FILTER, type: 'income' })
  })

  it('shows the chosen tab', async () => {
    mockServer(ledgerRoutes(THREE))
    renderList({ ...NO_FILTER, type: 'income' })
    await screen.findByTestId('entry-1')
    expect(screen.getByRole('tab', { name: 'Income' })).toHaveAttribute('aria-selected', 'true')
  })

  it('opens the filter sheet and applies its choices, keeping the type and the search', async () => {
    mockServer(ledgerRoutes(THREE, { [`GET ${API}/contacts`]: page([{ id: 1 }]) }))
    const { user, onFilter } = renderList({ ...NO_FILTER, type: 'expense', search: 'a' })
    await screen.findByTestId('entry-1')
    await user.click(screen.getByTestId('open-filters'))
    await user.click(await screen.findByRole('radio', { name: /^Supplies/ }))
    await user.click(screen.getByRole('checkbox', { name: /^Travel/ }))
    await user.click(screen.getByTestId('filter-apply'))
    expect(screen.queryByTestId('filter-apply')).not.toBeInTheDocument()
    const edit = onFilter.mock.calls.at(-1)?.[0] as FilterEdit
    // The sheet does not own the type and the search, so whatever they are when it closes stays.
    expect(edit({ ...NO_FILTER, type: 'income', search: 'b' })).toEqual({ ...NO_FILTER, type: 'income', search: 'b', categoryId: 9, labelIds: [7] })
  })

  it('shows the filters in use and takes one off', async () => {
    mockServer(ledgerRoutes(THREE))
    const filter = { ...NO_FILTER, categoryId: 9, year: 2026 }
    const { user, asked } = renderList(filter)
    await screen.findByTestId('entry-1')
    expect(screen.getByTestId('open-filters')).toHaveTextContent('Filter · 2')
    expect(await screen.findByRole('button', { name: 'Remove filter Supplies' })).toBeInTheDocument()
    expect(screen.getByText('Showing 3 entries')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove filter 2026' }))
    expect(asked()).toEqual({ ...NO_FILTER, categoryId: 9 })
  })

  it('loads 25 entries, then the rest, and uses the server totals until all are there', async () => {
    const server = mockServer(ledgerRoutes([], { [`GET ${API}/ledger`]: paged(MANY), [`GET ${API}/ledger-pl-summary`]: json({ income: 1600, expense: -639.99, profit: 960 }) }))
    const { user } = renderList()
    await screen.findByTestId('entry-100')
    expect(screen.getAllByTestId(/^entry-\d+$/)).toHaveLength(25)
    expect(screen.getByText('32 entries')).toBeInTheDocument()
    expect(screen.getByTestId('viewing')).toHaveTextContent('Viewing 1–25 of 32')
    // The server's "went out" comes a cent short; the API layer puts it back.
    expect(await within(screen.getByTestId('ledger-totals')).findByText('$640.00')).toBeInTheDocument()

    await user.click(screen.getByTestId('load-more'))
    await waitFor(() => expect(screen.getAllByTestId(/^entry-\d+$/)).toHaveLength(32))
    expect(server.calls(`GET ${API}/ledger`).map((call) => call.query.page)).toEqual(['1', '2'])
    expect(screen.queryByTestId('load-more')).not.toBeInTheDocument()
    expect(screen.getByTestId('viewing')).toHaveTextContent('Viewing 1–32 of 32')
    expect(within(screen.getByTestId('ledger-totals')).getByText('$1,600.00')).toBeInTheDocument()
  })

  it('says so when the next page does not load, and keeps what it has', async () => {
    const pages = paged(MANY)
    mockServer(ledgerRoutes([], { [`GET ${API}/ledger`]: (request) => (request.query.page === '2' ? fail('Too many requests.', 429) : (pages as (r: typeof request) => ReturnType<typeof page>)(request)) }))
    const { user } = renderList()
    await screen.findByTestId('entry-100')
    await user.click(screen.getByTestId('load-more'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('Too many requests.')
    expect(screen.getAllByTestId(/^entry-\d+$/)).toHaveLength(25)
    expect(screen.getByTestId('load-more')).toBeInTheDocument()
  })

  it('exports every entry the filters match, not only the loaded page', async () => {
    const server = mockServer(ledgerRoutes([], { [`GET ${API}/ledger`]: paged(MANY) }))
    const { user } = renderList({ ...NO_FILTER, type: 'expense' })
    await screen.findByTestId('entry-100')
    await user.click(screen.getByTestId('export-csv'))
    await waitFor(() => expect(downloadCsv).toHaveBeenCalledTimes(1))
    const [filename, rows] = vi.mocked(downloadCsv).mock.calls[0]
    expect(filename).toMatch(/^skyclerk-ledger-\d{4}-\d{2}-\d{2}\.csv$/)
    expect(rows).toHaveLength(33)
    expect(rows[0]).toEqual(['Date', 'Type', 'Contact', 'Person', 'Category', 'Labels', 'Amount', 'Note', 'Files'])
    expect(server.calls(`GET ${API}/ledger`).filter((call) => call.query.type === 'expense').map((call) => call.query.page)).toEqual(['1', '1', '2'])
    expect(await screen.findByTestId('toast')).toHaveTextContent('32 entries exported.')
  })

  it('says why an export did not finish', async () => {
    const server = mockServer(ledgerRoutes(THREE))
    const { user } = renderList()
    await screen.findByTestId('entry-1')
    server.on({ [`GET ${API}/ledger`]: fail('The server is having a bad day.', 500) })
    await user.click(screen.getByTestId('export-csv'))
    expect(await screen.findByTestId('dialog-title')).toHaveTextContent('The export did not finish')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('The server is having a bad day.')
    expect(downloadCsv).not.toHaveBeenCalled()
  })
})

describe('LedgerList: picking and deleting', () => {
  /** Draws three entries and starts picking. */
  async function startPicking(routes: Record<string, Handler>, openId: number | null = null) {
    const server = mockServer(ledgerRoutes([], routes))
    const view = renderList(NO_FILTER, openId)
    await screen.findByTestId('entry-1')
    await view.user.click(screen.getByTestId('select-start'))
    return { ...view, server }
  }

  it('turns the rows into checkboxes and counts the ticks', async () => {
    const { user } = await startPicking(livingLedger(THREE))
    expect(screen.getByTestId('select-bar')).toHaveTextContent('Tap the entries to delete')
    expect(screen.getByTestId('select-delete')).toBeDisabled()
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: /^Acme/ }))
    expect(screen.getByTestId('select-bar')).toHaveTextContent('1 of 3 selected')
    expect(screen.getByTestId('select-delete')).toHaveTextContent('Delete 1 entry')
    await user.click(screen.getByRole('checkbox', { name: /^Acme/ }))
    expect(screen.getByTestId('select-bar')).toHaveTextContent('Tap the entries to delete')
  })

  it('ticks every row on screen, and none again', async () => {
    const { user } = await startPicking(livingLedger(THREE))
    await user.click(screen.getByTestId('select-all'))
    expect(screen.getAllByRole('checkbox').every((box) => (box as HTMLInputElement).checked)).toBe(true)
    expect(screen.getByTestId('select-delete')).toHaveTextContent('Delete 3 entries')
    expect(screen.getByTestId('select-all')).toHaveTextContent('Select none')
    await user.click(screen.getByTestId('select-all'))
    expect(screen.getAllByRole('checkbox').some((box) => (box as HTMLInputElement).checked)).toBe(false)
  })

  it('leaves picking without deleting anything', async () => {
    const { user, server } = await startPicking(livingLedger(THREE))
    await user.click(screen.getByTestId('select-all'))
    await user.click(screen.getByTestId('select-cancel'))
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.getByTestId('entry-1')).toHaveAttribute('href', '/ledger/1')
    expect(server.requests.filter((request) => request.method === 'DELETE')).toHaveLength(0)
  })

  it('asks before deleting, and deletes nothing when the answer is no', async () => {
    const { user, server } = await startPicking(livingLedger(THREE))
    await user.click(screen.getByRole('checkbox', { name: /^Acme/ }))
    await user.click(screen.getByRole('checkbox', { name: /^Bluebird/ }))
    await user.click(screen.getByTestId('select-delete'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Delete 2 entries?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Are you sure you want to delete 2 ledger entries?')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(server.requests.filter((request) => request.method === 'DELETE')).toHaveLength(0)
    expect(screen.getByTestId('select-bar')).toHaveTextContent('2 of 3 selected')
  })

  it('deletes the ticked entries, says so, and shows the shorter list', async () => {
    const { user, server } = await startPicking(livingLedger(THREE))
    await user.click(screen.getByRole('checkbox', { name: /^Acme/ }))
    await user.click(screen.getByRole('checkbox', { name: /^Bluebird/ }))
    await user.click(screen.getByTestId('select-delete'))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByTestId('toast')).toHaveTextContent('2 ledger entries deleted.')
    expect(server.calls(`DELETE ${API}/ledger/1`)).toHaveLength(1)
    expect(server.calls(`DELETE ${API}/ledger/3`)).toHaveLength(1)
    expect(server.calls(`DELETE ${API}/ledger/2`)).toHaveLength(0)
    await waitFor(() => expect(screen.queryByTestId('entry-1')).not.toBeInTheDocument())
    expect(screen.getByTestId('entry-2')).toHaveAttribute('href', '/ledger/2')
    expect(within(screen.getByTestId('ledger-totals')).getAllByText('$84.12').length).toBeGreaterThan(0)
  })

  it('keeps what could not be deleted ticked and says what happened', async () => {
    const { user } = await startPicking(livingLedger(THREE, [3]))
    await user.click(screen.getByTestId('select-all'))
    await user.click(screen.getByTestId('select-delete'))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByText('1 entry could not be deleted')).toBeInTheDocument()
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('This entry is locked.')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('2 ledger entries deleted.')
    await user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(screen.queryByTestId('entry-1')).not.toBeInTheDocument())
    expect(screen.getByRole('checkbox', { name: /^Bluebird/ })).toBeChecked()
    expect(screen.getByTestId('select-bar')).toHaveTextContent('1 of 1 selected')
  })

  it('closes the entry beside the list when it was one of the deleted', async () => {
    const { user, location } = await startPicking(livingLedger(THREE), 2)
    await user.click(screen.getByRole('checkbox', { name: /^Home Depot/ }))
    await user.click(screen.getByTestId('select-delete'))
    await user.click(screen.getByTestId('dialog-confirm'))
    await screen.findByTestId('toast')
    expect(location()).toBe('/ledger')
  })

  it('says that older entries need loading before they can be picked', async () => {
    mockServer(ledgerRoutes([], { [`GET ${API}/ledger`]: paged(MANY) }))
    const { user } = renderList()
    await screen.findByTestId('entry-100')
    await user.click(screen.getByTestId('select-start'))
    expect(screen.getByTestId('select-bar')).toHaveTextContent('Load more to pick older ones.')
    await user.click(screen.getByTestId('select-all'))
    expect(screen.getByTestId('select-delete')).toHaveTextContent('Delete 25 entries')
  })
})
