//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Activity } from '../../api/types'
import { renderScreen } from '../../test/render'
import { fail, mockServer, page, type Reply, type SeenRequest } from '../../test/server'
import { ActivityScreen } from './ActivityScreen'
import { makeActivity } from './testData'

const ACTIVITIES = 'GET /api/v3/1/activities'

/** A moment on the test computer's own clock, written the way the server writes moments. */
function at(year: number, month: number, day: number, hour = 10, minute = 30): string {
  return new Date(year, month, day, hour, minute).toISOString()
}

/** Builds a run of lines with ids counting down from the given one, all at one moment. */
function run(count: number, firstId: number, created_at: string): Activity[] {
  return Array.from({ length: count }, (_, index) => makeActivity({ id: firstId - index, created_at }))
}

/** Draws the screen at its own address. */
function renderActivity(shell = {}) {
  return renderScreen(<ActivityScreen />, { route: '/activity', shell })
}

/** Returns the headings of the days on screen, in order. */
function dayTitles(): string[] {
  return screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent ?? '')
}

describe('ActivityScreen', () => {
  beforeEach(() => {
    // Only the clock is held still, so "today" and "yesterday" mean the same on every run.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 29, 15) })
  })

  it('says what it is and leads back to the Dashboard', async () => {
    mockServer({ [ACTIVITIES]: page([]) })
    renderActivity()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('What happened.')
    expect(screen.getByTestId('back')).toHaveAttribute('href', '/')
    expect(document.title).toBe('Skyclerk | Activity')
    await screen.findByTestId('activity-empty')
  })

  it('says it is reading while the log is on its way', () => {
    mockServer({ [ACTIVITIES]: () => new Promise<Reply>(() => {}) })
    renderActivity()
    expect(screen.getByText('Reading the log…')).toBeInTheDocument()
    expect(screen.queryByTestId('load-more')).toBeNull()
  })

  it('asks for the newest twenty-five lines', async () => {
    const server = mockServer({ [ACTIVITIES]: page([makeActivity()]) })
    renderActivity()
    await screen.findByTestId('activity-4410')
    expect(server.calls(ACTIVITIES)).toHaveLength(1)
    expect(server.calls(ACTIVITIES)[0].query).toEqual({ page: '1', limit: '25', order: 'id', sort: 'DESC' })
  })

  it('says so when nothing has happened, and offers to add an entry', async () => {
    mockServer({ [ACTIVITIES]: page([]) })
    const openAddChooser = vi.fn()
    const { user } = renderActivity({ openAddChooser })
    const empty = within(await screen.findByTestId('activity-empty'))
    expect(empty.getByRole('heading', { name: 'Nothing has happened yet' })).toBeInTheDocument()
    expect(empty.getByText('Every entry added, changed or deleted and every receipt sent in is written down here.')).toBeInTheDocument()
    expect(screen.queryByTestId('load-more')).toBeNull()
    expect(screen.queryByTestId('activity-range')).toBeNull()

    await user.click(empty.getByRole('button', { name: 'Add an entry' }))
    expect(openAddChooser).toHaveBeenCalledOnce()
  })

  it('shows the server’s reason when the log does not load, and loads it on a second try', async () => {
    const server = mockServer({ [ACTIVITIES]: fail('The log is resting.', 500) })
    const { user } = renderActivity()
    expect(await screen.findByRole('alert')).toHaveTextContent('The log is resting.')

    server.on({ [ACTIVITIES]: page([makeActivity()]) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('activity-4410')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('groups the lines by day, newest first, and marks today', async () => {
    mockServer({
      [ACTIVITIES]: page([
        makeActivity({ id: 5, created_at: at(2026, 11, 29, 9, 5) }),
        makeActivity({ id: 4, created_at: at(2026, 11, 29, 0, 1) }),
        makeActivity({ id: 3, created_at: at(2026, 11, 28, 23, 59) }),
        makeActivity({ id: 2, created_at: at(2026, 11, 23, 16, 12) }),
        makeActivity({ id: 1, created_at: at(2025, 11, 31, 8, 0) }),
      ]),
    })
    renderActivity()
    await screen.findByTestId('activity-5')
    expect(dayTitles()).toEqual(['Today', 'Yesterday', 'Wednesday, December 23', 'Wednesday, December 31'])
    // The year is said only for a day of another year.
    expect(screen.getByText('2025')).toBeInTheDocument()
    expect(screen.queryByText('2026')).toBeNull()

    const today = screen.getByRole('heading', { name: 'Today' }).closest('section') as HTMLElement
    expect(within(today).getByTestId('activity-5')).toBeInTheDocument()
    expect(within(today).getByTestId('activity-4')).toBeInTheDocument()
    expect(within(today).queryByTestId('activity-3')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Today' })).toHaveClass('text-on-sun')
    expect(screen.getByRole('heading', { name: 'Yesterday' })).not.toHaveClass('text-on-sun')
  })

  it('says the time of each line under its day, and who did what', async () => {
    mockServer({ [ACTIVITIES]: page([makeActivity({ created_at: at(2026, 11, 23, 16, 12) })]) })
    renderActivity()
    const row = await screen.findByTestId('activity-4410')
    expect(row).toHaveTextContent('Home Depot')
    expect(row).toHaveTextContent('Added by Jane · 4:12 PM')
    expect(row).toHaveTextContent('−$84.12')
    expect(row).toHaveTextContent('Expense')
    expect(screen.getByRole('link', { name: /Jane added an expense of \$84\.12 for Home Depot\./ })).toHaveAttribute('href', '/ledger/912')
  })

  it('draws a name from the server as plain text', async () => {
    mockServer({ [ACTIVITIES]: page([makeActivity({ name: '<i>Sneaky</i>', message: '<b>ignored</b>' })]) })
    renderActivity()
    const row = await screen.findByTestId('activity-4410')
    expect(row).toHaveTextContent('<i>Sneaky</i>')
    expect(row.querySelector('i, b')).toBeNull()
  })

  it('does not lead to an entry the server says is gone', async () => {
    // The server sends an empty entry in place of a deleted one.
    mockServer({ [ACTIVITIES]: page([{ ...makeActivity({ sub_action: 'delete' }), ledger: { id: 0 } }]) })
    renderActivity()
    await screen.findByTestId('activity-4410')
    expect(screen.queryByRole('link', { name: /Jane deleted/ })).toBeNull()
    expect(screen.getByText('−$84.12')).toHaveClass('line-through')
  })

  it('offers no more when the first page is the whole log', async () => {
    mockServer({ [ACTIVITIES]: page(run(3, 3, at(2026, 11, 29))) })
    renderActivity()
    await screen.findByTestId('activity-3')
    expect(screen.queryByTestId('load-more')).toBeNull()
    expect(screen.getByTestId('activity-range')).toHaveTextContent('Viewing 1–3 of 3')
  })

  it('loads the next page under the first and says how far down the log it is', async () => {
    const server = mockServer({
      [ACTIVITIES]: (request: SeenRequest) =>
        request.query.page === '2' ? page(run(5, 5, at(2026, 11, 20)), { total: 30, offset: 25 }) : page(run(25, 30, at(2026, 11, 29)), { lastPage: false, total: 30 }),
    })
    const { user } = renderActivity()
    await screen.findByTestId('activity-30')
    expect(screen.getAllByTestId(/^activity-\d+$/)).toHaveLength(25)
    expect(screen.getByTestId('activity-range')).toHaveTextContent('Viewing 1–25 of 30')

    await user.click(screen.getByTestId('load-more'))
    await screen.findByTestId('activity-1')
    expect(screen.getAllByTestId(/^activity-\d+$/)).toHaveLength(30)
    expect(screen.getByTestId('activity-range')).toHaveTextContent('Viewing 1–30 of 30')
    expect(screen.queryByTestId('load-more')).toBeNull()
    expect(server.calls(ACTIVITIES).map((call) => call.query.page)).toEqual(['1', '2'])
    expect(server.calls(ACTIVITIES)[1].query).toMatchObject({ limit: '25', order: 'id', sort: 'DESC' })
    expect(dayTitles()).toEqual(['Today', 'Sunday, December 20'])
  })

  it('puts a line of the next page under the day it shares with the first page', async () => {
    mockServer({
      [ACTIVITIES]: (request: SeenRequest) =>
        request.query.page === '2' ? page(run(2, 2, at(2026, 11, 29, 8)), { total: 27, offset: 25 }) : page(run(25, 27, at(2026, 11, 29, 9)), { lastPage: false, total: 27 }),
    })
    const { user } = renderActivity()
    await screen.findByTestId('activity-27')
    await user.click(screen.getByTestId('load-more'))
    await screen.findByTestId('activity-1')
    expect(dayTitles()).toEqual(['Today'])
  })

  it('shows the button as busy while the next page is on its way, and asks only once', async () => {
    let release: (reply: Reply) => void = () => {}
    const server = mockServer({
      [ACTIVITIES]: (request: SeenRequest) =>
        request.query.page === '2' ? new Promise<Reply>((resolve) => (release = resolve)) : page(run(25, 30, at(2026, 11, 29)), { lastPage: false, total: 30 }),
    })
    const { user } = renderActivity()
    await screen.findByTestId('activity-30')
    await user.click(screen.getByTestId('load-more'))
    await waitFor(() => expect(screen.getByTestId('load-more')).toBeDisabled())
    expect(screen.getByTestId('load-more')).toHaveAttribute('aria-busy', 'true')
    await user.click(screen.getByTestId('load-more'))
    expect(server.calls(ACTIVITIES)).toHaveLength(2)

    release(page(run(5, 5, at(2026, 11, 20)), { total: 30, offset: 25 }))
    await screen.findByTestId('activity-1')
  })

  it('keeps the lines and says why when the next page does not load, and loads it on a second try', async () => {
    let isDown = true
    mockServer({
      [ACTIVITIES]: (request: SeenRequest) => {
        if (request.query.page !== '2') return page(run(25, 30, at(2026, 11, 29)), { lastPage: false, total: 30 })
        return isDown ? fail('The log is resting.', 500) : page(run(5, 5, at(2026, 11, 20)), { total: 30, offset: 25 })
      },
    })
    const { user } = renderActivity()
    await screen.findByTestId('activity-30')
    await user.click(screen.getByTestId('load-more'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('The log is resting.')
    expect(screen.getAllByTestId(/^activity-\d+$/)).toHaveLength(25)

    isDown = false
    await user.click(screen.getByTestId('load-more'))
    await screen.findByTestId('activity-1')
    expect(screen.queryByTestId('form-error')).toBeNull()
  })

  it('counts a line only once when the log grew between two pages', async () => {
    mockServer({
      [ACTIVITIES]: (request: SeenRequest) =>
        // A new line pushed the last one of the first page onto the second.
        request.query.page === '2' ? page(run(3, 6, at(2026, 11, 20)), { total: 31, offset: 25 }) : page(run(25, 30, at(2026, 11, 20)), { lastPage: false, total: 30 }),
    })
    const { user } = renderActivity()
    await screen.findByTestId('activity-30')
    await user.click(screen.getByTestId('load-more'))
    await screen.findByTestId('activity-4')
    expect(screen.getAllByTestId(/^activity-\d+$/)).toHaveLength(27)
  })
})
