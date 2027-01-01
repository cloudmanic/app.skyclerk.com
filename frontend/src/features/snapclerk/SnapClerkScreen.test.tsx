//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Shell } from '../../app/shell-context'
import { renderScreen } from '../../test/render'
import { fail, json, mockServer, page, type Handler } from '../../test/server'
import { ReceiptScreen } from './ReceiptScreen'
import { POLL_MS, SnapClerkScreen } from './SnapClerkScreen'
import { freezeToday, pendingReceipt, processedReceipt, rejectedReceipt, stubMedia } from './testing'
import { WIDE } from '../../lib/useMedia'

const LIST = 'GET /api/v3/1/snapclerk'
const USAGE = 'GET /api/v3/1/snapclerk/usage'

/** The three receipts most tests show, newest first, one in each state. */
const THREE = [pendingReceipt(3, { category: 'Meals' }), processedReceipt(2), rejectedReceipt(1)]

/** Stands in for the server with a list and this month's count. */
function serve(list: Handler, used: number | Handler = 3) {
  return mockServer({ [LIST]: list, [USAGE]: typeof used === 'number' ? json({ count: used }) : used })
}

/** Draws Snap!Clerk the way the app mounts it: the list with the receipt as its child route. */
function open(route = '/snapclerk', shell: Partial<Shell> = {}) {
  return renderScreen(null, {
    route,
    path: '/unused',
    shell,
    routes: [{ path: '/snapclerk', element: <SnapClerkScreen />, children: [{ path: ':id', element: <ReceiptScreen /> }] }],
  })
}

/** Returns the ids of the rows on screen, top to bottom. */
function rowIds(): number[] {
  return screen.getAllByTestId(/^receipt-\d+$/).map((row) => Number(row.getAttribute('data-testid')?.replace('receipt-', '')))
}

describe('SnapClerkScreen on a phone', () => {
  beforeEach(() => {
    freezeToday()
    stubMedia()
  })

  it('says it is getting the receipts', () => {
    serve(() => new Promise(() => {}))
    open()
    expect(screen.getByText('Getting your receipts…')).toBeInTheDocument()
    expect(screen.getByTestId('screen-title')).toHaveTextContent('Snap it. We’ll do the typing.')
    expect(document.title).toBe('Skyclerk | Snap!Clerk')
  })

  it('welcomes a business that has not sent a receipt yet', async () => {
    serve(page([]), 0)
    open()
    expect(await screen.findByTestId('snapclerk-welcome')).toBeInTheDocument()
    expect(screen.getByText('Receipts in, bookkeeping done.')).toBeInTheDocument()
    // A count of nothing says nothing, so it is left out until there is something to count.
    expect(screen.queryByTestId('snap-counter')).toBeNull()
    expect(screen.queryByText('Sent in')).toBeNull()
    expect(screen.queryByTestId('load-more')).toBeNull()
  })

  it('opens the snap sheet from the main key', async () => {
    const snapReceipt = vi.fn()
    serve(page([]), 0)
    const { user } = open('/snapclerk', { snapReceipt })
    await screen.findByTestId('snapclerk-welcome')
    await user.click(screen.getByTestId('snapclerk-snap'))
    expect(snapReceipt).toHaveBeenCalledOnce()
    expect(screen.getByTestId('snapclerk-snap')).toHaveTextContent('Snap a receipt')
  })

  it('says what went wrong and loads again on request', async () => {
    const server = serve(fail('The server is having a bad day.', 500))
    const { user } = open()
    expect(await screen.findByText('The server is having a bad day.')).toBeInTheDocument()
    expect(screen.queryByTestId('snapclerk-welcome')).toBeNull()
    server.on({ [LIST]: page(THREE) })
    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByTestId('receipt-3')).toBeInTheDocument()
  })

  it('lists the receipts newest first, each with its status', async () => {
    const server = serve(page(THREE))
    open()
    expect(await screen.findByRole('heading', { name: 'Sent in' })).toBeInTheDocument()
    expect(rowIds()).toEqual([3, 2, 1])
    expect(server.calls(LIST)[0].query).toMatchObject({ page: '1', limit: '25' })

    const pending = within(screen.getByTestId('receipt-3'))
    expect(pending.getByText('Being read')).toBeInTheDocument()
    expect(pending.getByText('Snapped Dec 22 · Meals')).toBeInTheDocument()
    expect(pending.getByText('Pending')).toHaveClass('text-pen')

    const processed = within(screen.getByTestId('receipt-2'))
    expect(processed.getByText('Office Depot')).toBeInTheDocument()
    expect(processed.getByText('Dec 22 · Office Supplies')).toBeInTheDocument()
    expect(processed.getByText('\u2212$63.18')).toBeInTheDocument()
    expect(processed.getByText('Processed')).toHaveClass('text-in')

    const rejected = screen.getByTestId('receipt-1')
    expect(within(rejected).getByText('Could not be filed')).toBeInTheDocument()
    expect(within(rejected).getByText('Rejected')).toHaveClass('text-out')

    expect(screen.getByText('Processed receipts stay attached to their ledger entry.')).toBeInTheDocument()
    expect(screen.queryByTestId('load-more')).toBeNull()
  })

  it('shows a thumbnail for each receipt that has one', async () => {
    serve(page(THREE))
    open()
    const row = await screen.findByTestId('receipt-2')
    expect(row.querySelector('img')).toHaveAttribute('src', 'https://cdn.test/9002_thumb.jpg?sig=1')
  })

  it('explains how it works and what the marks mean under the list', async () => {
    serve(page(THREE))
    open()
    expect(await screen.findByRole('heading', { name: 'How it works' })).toBeInTheDocument()
    expect(screen.getByText('Snap the receipt')).toBeInTheDocument()
    expect(screen.getByTestId('status-key')).toBeInTheDocument()
    expect(screen.getByTestId('snapclerk-help')).toHaveAttribute('href', '/support')
  })

  it.each([
    [0, '0 of 100 used this month.', '100 to go', null],
    [3, '3 of 100 used this month.', '97 to go', null],
    [99, '99 of 100 used this month.', '1 to go', null],
    [100, '100 of 100 used this month.', 'all used', /That is all 100 for this month/],
    [120, '120 of 100 used this month.', '20 over', /That is 20 more than the 100 a month includes/],
  ])('counts %i receipts used this month', async (used, count, note, more) => {
    serve(page(THREE), used)
    open()
    const counter = await screen.findByTestId('snap-counter')
    expect(counter).toHaveTextContent(count)
    expect(within(counter).getByText(note)).toBeInTheDocument()
    if (more) expect(screen.getByTestId('snap-counter-more')).toHaveTextContent(more)
    else expect(screen.queryByTestId('snap-counter-more')).toBeNull()
    // Going over is said, not punished: the key still works.
    expect(screen.getByTestId('snapclerk-snap')).toBeEnabled()
  })

  it('still lists the receipts when the count cannot be loaded', async () => {
    serve(page(THREE), fail('No count today.', 500))
    open()
    expect(await screen.findByTestId('receipt-3')).toBeInTheDocument()
    expect(await screen.findByText('We could not load this month’s count.')).toBeInTheDocument()
    expect(screen.queryByTestId('snap-counter')).toBeNull()
  })

  it('loads the next 25 on request', async () => {
    const first = Array.from({ length: 25 }, (_, index) => pendingReceipt(30 - index))
    const second = Array.from({ length: 5 }, (_, index) => processedReceipt(5 - index))
    const server = serve((request) => (request.query.page === '2' ? page(second, { total: 30, offset: 25 }) : page(first, { lastPage: false, total: 30 })))
    const { user } = open()
    await screen.findByTestId('receipt-30')
    expect(rowIds()).toHaveLength(25)
    expect(screen.getByText('25 of 30')).toBeInTheDocument()
    expect(screen.queryByText('Processed receipts stay attached to their ledger entry.')).toBeNull()

    await user.click(screen.getByTestId('load-more'))
    expect(await screen.findByTestId('receipt-1')).toBeInTheDocument()
    expect(rowIds()).toEqual([...first, ...second].map((receipt) => receipt.id))
    expect(server.calls(LIST).some((call) => call.query.page === '2' && call.query.limit === '25')).toBe(true)
    expect(screen.queryByTestId('load-more')).toBeNull()
    expect(screen.queryByText('25 of 30')).toBeNull()
  })

  it('says so when the next page does not load, and keeps what it has', async () => {
    const first = Array.from({ length: 25 }, (_, index) => processedReceipt(30 - index))
    serve((request) => (request.query.page === '2' ? fail('The server is having a bad day.', 500) : page(first, { lastPage: false, total: 30 })))
    const { user } = open()
    await screen.findByTestId('receipt-30')
    await user.click(screen.getByTestId('load-more'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('The server is having a bad day.')
    expect(rowIds()).toHaveLength(25)
    expect(screen.getByTestId('load-more')).toBeInTheDocument()
  })

  it('opens a receipt in place of the list, and comes back', async () => {
    serve(page(THREE))
    const { user, location } = open()
    await user.click(await screen.findByTestId('receipt-2'))
    expect(location()).toBe('/snapclerk/2')
    expect(await screen.findByRole('heading', { name: 'Office Depot' })).toBeInTheDocument()
    expect(screen.getByTestId('receipt-open-entry')).toHaveAttribute('href', '/ledger/502')
    // The list is gone: a phone shows one or the other.
    expect(screen.queryByRole('heading', { name: 'Sent in' })).toBeNull()
    expect(screen.queryByTestId('snapclerk-snap')).toBeNull()
    await user.click(screen.getByTestId('back'))
    expect(location()).toBe('/snapclerk')
    expect(await screen.findByRole('heading', { name: 'Sent in' })).toBeInTheDocument()
  })

  it('opens a receipt straight from its address', async () => {
    serve(page(THREE))
    open('/snapclerk/1')
    expect(await screen.findByRole('heading', { name: 'Could not be filed' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Sent in' })).toBeNull()
  })

  it('offers another try on a rejected row', async () => {
    const snapReceipt = vi.fn()
    serve(page(THREE))
    const { user } = open('/snapclerk', { snapReceipt })
    await user.click(await screen.findByTestId('snap-again-1'))
    expect(snapReceipt).toHaveBeenCalledOnce()
    expect(screen.queryByTestId('snap-again-2')).toBeNull()
    expect(screen.queryByTestId('snap-again-3')).toBeNull()
  })
})

describe('SnapClerkScreen while a receipt is being read', () => {
  beforeEach(() => {
    stubMedia()
    vi.useFakeTimers({ shouldAdvanceTime: true })
  })

  it('loads the list again now and then, and shows what changed', async () => {
    const server = serve(page([pendingReceipt(3)]))
    open()
    expect(await screen.findByText('Being read')).toBeInTheDocument()
    expect(server.calls(LIST)).toHaveLength(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS - 1000)
    })
    expect(server.calls(LIST)).toHaveLength(1)

    server.on({ [LIST]: page([processedReceipt(3)]) })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
    })
    expect(server.calls(LIST)).toHaveLength(2)
    expect(await screen.findByText('Office Depot')).toBeInTheDocument()
    expect(within(screen.getByTestId('receipt-3')).getByText('Processed')).toBeInTheDocument()
  })

  it('stops looking once nothing is pending', async () => {
    const server = serve(page([pendingReceipt(3)]))
    open()
    await screen.findByText('Being read')
    server.on({ [LIST]: page([rejectedReceipt(3)]) })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS + 1000)
    })
    await screen.findByText('Could not be filed')
    const settled = server.calls(LIST).length
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS * 3)
    })
    expect(server.calls(LIST)).toHaveLength(settled)
  })

  it('does not look again when no receipt is pending', async () => {
    const server = serve(page([processedReceipt(2), rejectedReceipt(1)]))
    open()
    await screen.findByText('Office Depot')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS * 3)
    })
    expect(server.calls(LIST)).toHaveLength(1)
  })

  it('keeps the list on screen when a look in the background fails', async () => {
    const server = serve(page([pendingReceipt(3)]))
    open()
    await screen.findByText('Being read')
    server.on({ [LIST]: fail('The server is having a bad day.', 500) })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS + 1000)
    })
    await waitFor(() => expect(server.calls(LIST).length).toBeGreaterThan(1))
    expect(screen.getByTestId('receipt-3')).toBeInTheDocument()
    expect(screen.queryByText('The server is having a bad day.')).toBeNull()
  })
})

describe('SnapClerkScreen on a wide window', () => {
  beforeEach(() => {
    freezeToday()
    stubMedia(WIDE)
  })

  it('stands the newest receipt beside the list', async () => {
    serve(page(THREE))
    const { location } = open()
    const pane = within(await screen.findByTestId('receipt-pane'))
    expect(await pane.findByRole('heading', { name: 'Being read' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Sent in' })).toBeInTheDocument()
    expect(screen.getByTestId('receipt-3')).toHaveAttribute('aria-current', 'true')
    expect(screen.getByTestId('receipt-2')).not.toHaveAttribute('aria-current')
    // Showing the first receipt is not a move to another address.
    expect(location()).toBe('/snapclerk')
  })

  it('opens the picked receipt beside the list and keeps the list', async () => {
    serve(page(THREE))
    const { user, location } = open()
    await user.click(await screen.findByTestId('receipt-2'))
    expect(location()).toBe('/snapclerk/2')
    const pane = within(await screen.findByTestId('receipt-pane'))
    expect(await pane.findByRole('heading', { name: 'Office Depot' })).toBeInTheDocument()
    expect(pane.getByTestId('receipt-open-entry')).toHaveAttribute('href', '/ledger/502')
    expect(rowIds()).toEqual([3, 2, 1])
    expect(screen.getByTestId('receipt-2')).toHaveAttribute('aria-current', 'true')
    expect(screen.getByTestId('receipt-3')).not.toHaveAttribute('aria-current')
    expect(screen.getAllByTestId('receipt-pane')).toHaveLength(1)
  })

  it('keeps the snap key and the count in the hero', async () => {
    const snapReceipt = vi.fn()
    serve(page(THREE))
    const { user } = open('/snapclerk', { snapReceipt })
    expect(await screen.findByTestId('snap-counter')).toHaveTextContent('3 of 100 used this month.')
    await user.click(screen.getByTestId('snapclerk-snap'))
    expect(snapReceipt).toHaveBeenCalledOnce()
    expect(screen.getAllByTestId('snapclerk-snap')).toHaveLength(1)
  })

  it('leaves "Snap again" to the open receipt', async () => {
    serve(page(THREE))
    const { user } = open()
    await user.click(await screen.findByTestId('receipt-1'))
    expect(await screen.findByTestId('receipt-snap-again')).toBeInTheDocument()
    expect(screen.queryByTestId('snap-again-1')).toBeNull()
  })

  it('shows the welcome alone when there are no receipts', async () => {
    serve(page([]), 0)
    open()
    expect(await screen.findByTestId('snapclerk-welcome')).toBeInTheDocument()
    expect(screen.queryByTestId('receipt-pane')).toBeNull()
  })

  it('says so beside the list when the address names a receipt that is not there', async () => {
    serve(page(THREE))
    open('/snapclerk/77')
    expect(await screen.findByText('We could not find this receipt.')).toBeInTheDocument()
    expect(rowIds()).toEqual([3, 2, 1])
  })
})
