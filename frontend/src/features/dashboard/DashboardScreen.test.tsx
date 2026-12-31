//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderScreen, TEST_ME } from '../../test/render'
import { fail, json, mockServer, page, type Handler, type Reply } from '../../test/server'
import { DashboardScreen, RECENT_ACTIVITY } from './DashboardScreen'
import { makeActivity } from './testData'

const ME = 'GET /oauth/me'
const MONTHS = 'GET /api/v3/1/reports/pnl'
const CATEGORIES = 'GET /api/v3/1/reports/pnl-category'
const ACTIVITIES = 'GET /api/v3/1/activities'
const SUMMARY = 'GET /api/v3/1/ledger-summary'

/** The months with entries, as the server sends them: it leaves the others out, and expenses are below zero. */
const PNL = [
  { date: '2025-12', income: 500, expense: -300, profit: 200 },
  { date: '2026-03', income: 1000, expense: -1200, profit: -200 },
  { date: '2026-10', income: 4200, expense: -3500, profit: 700 },
  { date: '2026-11', income: 3000, expense: -2481.25, profit: 518.75 },
  { date: '2026-12', income: 3338.95, expense: -2181.58, profit: 1157.3700000000001 },
]

/** This year by category, as the server sends it: by name. */
const BY_CATEGORY = [
  { name: 'Contract Labor', amount: -2400 },
  { name: 'Meals', amount: -486.35 },
  { name: 'Office', amount: -120 },
  { name: 'Rent', amount: -4800 },
  { name: 'Sales', amount: 11538.95 },
  { name: 'Software', amount: -1243.7 },
  { name: 'Travel', amount: -1012.6 },
]

const HAS_ENTRIES = { years: [{ year: 2026, count: 12 }], labels: [], categories: [] }
const NO_ENTRIES = { years: [], labels: [], categories: [] }

/** Stands in for the server with a business that has entries, changed by what a test passes. */
function serve(routes: Record<string, Handler> = {}) {
  return mockServer({ [ME]: json(TEST_ME), [MONTHS]: json(PNL), [CATEGORIES]: json(BY_CATEGORY), [ACTIVITIES]: page([makeActivity()]), [SUMMARY]: json(HAS_ENTRIES), ...routes })
}

/** Draws the Dashboard at an address. */
function renderDashboard(route = '/', shell = {}) {
  return renderScreen(<DashboardScreen />, { route, path: '/', shell })
}

/** Waits for the books and returns the sentence the hero says. */
async function headline(): Promise<string> {
  return (await screen.findByTestId('dashboard-headline')).textContent ?? ''
}

/** Returns the tab that is chosen. */
function chosenSpan(): string {
  return within(screen.getByRole('tablist', { name: 'What the headline adds up' })).getByRole('tab', { selected: true }).textContent ?? ''
}

describe('DashboardScreen', () => {
  beforeEach(() => {
    // Only the clock is held still, so "this year" and "this month" mean the same on every run.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 29, 15) })
  })

  it('greets the person by name while the books are on their way', async () => {
    serve({ [MONTHS]: () => new Promise<Reply>(() => {}) })
    renderDashboard()
    expect(screen.getByText('Adding up your year…')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('dashboard-greeting')).toHaveTextContent('Good afternoon, Jane.'))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Dashboard')
    expect(screen.getByText('Tue, Dec 29')).toBeInTheDocument()
    expect(document.title).toBe('Skyclerk | Dashboard')
    expect(screen.queryByTestId('back')).toBeNull()
  })

  it('asks for thirteen months, this year’s categories, the latest ten lines and whether there are entries', async () => {
    const server = serve()
    renderDashboard()
    await headline()
    expect(server.calls(MONTHS)).toHaveLength(1)
    expect(server.calls(MONTHS)[0].query).toEqual({ start: '2025-12-01', end: '2026-12-31', group: 'month', sort: 'asc' })
    expect(server.calls(CATEGORIES)[0].query).toEqual({ start: '2026-01-01', end: '2026-12-31', sort: 'asc' })
    expect(RECENT_ACTIVITY).toBe(10)
    expect(server.calls(ACTIVITIES)[0].query).toEqual({ page: '1', limit: '10', order: 'id', sort: 'DESC' })
    expect(server.calls(SUMMARY)).toHaveLength(1)
  })

  it('says what the year made in one sentence, with the profit as the figure', async () => {
    serve()
    renderDashboard()
    expect(await headline()).toBe('You made $2,176.12 this year.')
    expect(screen.getByRole('heading', { name: 'You made $2,176.12 this year.' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '$2,176.12', hidden: true })).toBeInTheDocument()
    expect(chosenSpan()).toBe('Year')
    const hero = within(screen.getByTestId('dashboard-story'))
    expect(hero.getByText('$11,538.95')).toHaveClass('text-in')
    expect(hero.getByText('$9,362.83')).toHaveClass('text-out')
    expect(hero.getByText('came in')).toBeInTheDocument()
    expect(hero.getByText('went out')).toBeInTheDocument()
  })

  it('remarks on this month in pen', async () => {
    serve()
    renderDashboard()
    expect(await screen.findByTestId('dashboard-insight')).toHaveTextContent('December is your best month of 2026 so far, $1,157 ahead.')
  })

  it('reads a loss differently', async () => {
    serve({ [MONTHS]: json([{ date: '2026-12', income: 100, expense: -5454.33, profit: -5354.33 }]) })
    renderDashboard()
    expect(await headline()).toBe('You lost $5,354.33 this year.')
    expect(screen.getByRole('img', { name: '$5,354.33', hidden: true })).toBeInTheDocument()
    expect(screen.getByTestId('dashboard-insight')).toHaveTextContent('December has cost $5,354 more than it brought in so far.')
  })

  it('says a year that came out even broke even, without a figure', async () => {
    serve({ [MONTHS]: json([{ date: '2026-12', income: 250, expense: -250, profit: 0 }]) })
    renderDashboard()
    expect(await headline()).toBe('You broke even this year.')
    expect(within(screen.getByTestId('dashboard-story')).queryByRole('img', { hidden: true })).toBeNull()
  })

  it('adds up this month or this quarter when its tab is chosen, and keeps the choice in the address', async () => {
    serve()
    const { user, location } = renderDashboard()
    await headline()
    await user.click(screen.getByRole('tab', { name: 'Month' }))
    expect(await headline()).toBe('You made $1,157.37 this month.')
    expect(location()).toBe('/?span=month')
    expect(chosenSpan()).toBe('Month')
    const hero = within(screen.getByTestId('dashboard-story'))
    expect(hero.getByText('$3,338.95')).toBeInTheDocument()
    expect(hero.getByText('$2,181.58')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Quarter' }))
    expect(await headline()).toBe('You made $2,376.12 this quarter.')
    expect(location()).toBe('/?span=quarter')
    expect(hero.getByText('$10,538.95')).toBeInTheDocument()
    expect(hero.getByText('$8,162.83')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Year' }))
    expect(await headline()).toBe('You made $2,176.12 this year.')
    expect(location()).toBe('/')
  })

  it('opens on the stretch the address names, and on the year for one it cannot read', async () => {
    serve()
    const first = renderDashboard('/?span=quarter')
    expect(await headline()).toBe('You made $2,376.12 this quarter.')
    expect(chosenSpan()).toBe('Quarter')
    first.unmount()

    renderDashboard('/?span=decade')
    expect(await headline()).toBe('You made $2,176.12 this year.')
    expect(chosenSpan()).toBe('Year')
  })

  it('asks the server only once however the tabs are used', async () => {
    const server = serve()
    const { user } = renderDashboard()
    await headline()
    await user.click(screen.getByRole('tab', { name: 'Month' }))
    await user.click(screen.getByRole('tab', { name: 'Quarter' }))
    expect(server.calls(MONTHS)).toHaveLength(1)
    expect(server.calls(CATEGORIES)).toHaveLength(1)
  })

  it('draws the last twelve months as bars with the best one circled and read out', async () => {
    serve()
    renderDashboard()
    const story = within(await screen.findByTestId('month-story'))
    expect(story.getAllByRole('button')).toHaveLength(12)
    expect(story.getByRole('button', { pressed: true })).toHaveAccessibleName('December 2026: $1,157.37')
    expect(story.getByText('best month')).toBeInTheDocument()
    const readout = within(story.getByTestId('month-readout'))
    expect(readout.getByTestId('month-name')).toHaveTextContent('December 2026')
    expect(readout.getByText('$3,338.95')).toBeInTheDocument()
    expect(readout.getByText('$2,181.58')).toBeInTheDocument()
    expect(readout.getByText('$1,157.37')).toBeInTheDocument()
  })

  it('shows a month’s income, expenses and profit when its bar is chosen, also for a month without entries', async () => {
    serve()
    const { user } = renderDashboard()
    const story = within(await screen.findByTestId('month-story'))
    await user.click(story.getByRole('button', { name: 'March 2026: −$200.00' }))
    const readout = within(story.getByTestId('month-readout'))
    expect(readout.getByTestId('month-name')).toHaveTextContent('March 2026')
    expect(readout.getByText('$1,000.00')).toBeInTheDocument()
    expect(readout.getByText('$1,200.00')).toBeInTheDocument()
    expect(readout.getByText('−$200.00')).toBeInTheDocument()
    expect(readout.getByText('lost')).toBeInTheDocument()

    await user.click(story.getByRole('button', { name: 'July 2026: $0.00' }))
    expect(readout.getByTestId('month-name')).toHaveTextContent('July 2026')
    expect(readout.getAllByText('$0.00')).toHaveLength(3)
  })

  it('draws the profit of all thirteen months as one line, with the empty months at zero', async () => {
    serve()
    renderDashboard()
    const trend = within(await screen.findByTestId('profit-trend'))
    expect(trend.getByText('Profit, Dec 2025 to Dec 2026')).toBeInTheDocument()
    expect(trend.getByRole('img')).toHaveAccessibleName('Profit by month over 13 months: 200, 0, 0, -200, 0, 0, 0, 0, 0, 0, 700, 519, 1157')
  })

  it('shows this year’s five largest expense categories, largest first', async () => {
    serve()
    renderDashboard()
    const spending = within(await screen.findByTestId('dashboard-spending'))
    expect(spending.getByRole('heading', { name: 'Where it went' })).toBeInTheDocument()
    expect(spending.getByText('2026')).toBeInTheDocument()
    expect(spending.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Rent$4,800.00', 'Contract Labor$2,400.00', 'Software$1,243.70', 'Travel$1,012.60', 'Meals$486.35'])
    expect(spending.getByTestId('all-categories')).toHaveAttribute('href', '/reports')
  })

  it('says so when nothing was spent this year', async () => {
    serve({ [CATEGORIES]: json([{ name: 'Sales', amount: 900 }]) })
    renderDashboard()
    const spending = within(await screen.findByTestId('dashboard-spending'))
    expect(spending.getByText('No expenses in 2026 yet.')).toBeInTheDocument()
    expect(spending.queryByTestId('all-categories')).toBeNull()
  })

  it('lists the latest lines of the log with the way to all of it', async () => {
    serve({ [ACTIVITIES]: page([makeActivity({ id: 2, created_at: new Date(2026, 11, 29, 9, 5).toISOString() }), makeActivity({ id: 1, action: 'income', amount: 420, name: 'Acme Design', created_at: new Date(2026, 11, 23, 9).toISOString() })], { lastPage: false, total: 131, limit: 10 }) })
    renderDashboard()
    const recent = within(await screen.findByTestId('dashboard-activity'))
    expect(recent.getByRole('heading', { name: 'Recent activity' })).toBeInTheDocument()
    expect(recent.getByTestId('activity-2')).toHaveTextContent('Added by Jane · 9:05 AM')
    expect(recent.getByTestId('activity-1')).toHaveTextContent('Added by Jane · Dec 23')
    expect(recent.getByTestId('activity-1')).toHaveTextContent('+$420.00')
    expect(recent.getByRole('link', { name: 'See all' })).toHaveAttribute('href', '/activity')
  })

  it('says so when the log is empty', async () => {
    serve({ [ACTIVITIES]: page([]) })
    renderDashboard()
    const recent = within(await screen.findByTestId('dashboard-activity'))
    expect(recent.getByText('Nothing has happened yet')).toBeInTheDocument()
    expect(recent.getByText('New entries and receipts show up here.')).toBeInTheDocument()
  })

  it('leads to the reports and the income statement', async () => {
    serve()
    renderDashboard()
    await headline()
    expect(screen.getByRole('link', { name: /^Reports\s*By category, label and contact/ })).toHaveAttribute('href', '/reports')
    expect(screen.getByRole('link', { name: /Income Statement/ })).toHaveAttribute('href', '/reports/income-statement')
    expect(screen.getByTestId('open-reports')).toHaveAttribute('href', '/reports')
  })

  it('welcomes a business with no entries at all and shows how to start', async () => {
    serve({ [MONTHS]: json([]), [CATEGORIES]: json([]), [ACTIVITIES]: page([]), [SUMMARY]: json(NO_ENTRIES) })
    renderDashboard()
    expect(await headline()).toBe('Hello.')
    expect(screen.getByTestId('dashboard-welcome')).toHaveTextContent('Welcome to your new Skyclerk account!')
    expect(screen.getByTestId('first-steps')).toBeInTheDocument()
    expect(screen.queryByTestId('month-story')).toBeNull()
    expect(screen.queryByTestId('dashboard-spending')).toBeNull()
    expect(screen.queryByTestId('dashboard-activity')).toBeNull()
    expect(screen.queryByRole('tablist')).toBeNull()
    // The reports stay within reach.
    expect(screen.getByRole('link', { name: /Income Statement/ })).toHaveAttribute('href', '/reports/income-statement')
  })

  it('starts an entry or a receipt from the welcome', async () => {
    serve({ [MONTHS]: json([]), [CATEGORIES]: json([]), [ACTIVITIES]: page([]), [SUMMARY]: json(NO_ENTRIES) })
    const addEntry = vi.fn()
    const snapReceipt = vi.fn()
    const { user } = renderDashboard('/', { addEntry, snapReceipt })
    await user.click(await screen.findByTestId('welcome-add-income'))
    await user.click(screen.getByTestId('welcome-add-expense'))
    await user.click(screen.getByTestId('welcome-snap-receipt'))
    expect(addEntry.mock.calls).toEqual([['income'], ['expense']])
    expect(snapReceipt).toHaveBeenCalledOnce()
  })

  it('still shows what happened to a business whose entries were all deleted', async () => {
    serve({ [MONTHS]: json([]), [CATEGORIES]: json([]), [ACTIVITIES]: page([makeActivity({ sub_action: 'delete', ledger: null })]), [SUMMARY]: json(NO_ENTRIES) })
    renderDashboard()
    expect(await headline()).toBe('Hello.')
    expect(within(screen.getByTestId('dashboard-activity')).getByTestId('activity-4410')).toHaveTextContent('Deleted by Jane')
  })

  it('does not welcome a business whose entries are all from earlier years', async () => {
    serve({ [MONTHS]: json([]), [CATEGORIES]: json([]), [SUMMARY]: json({ years: [{ year: 2019, count: 40 }], labels: [], categories: [] }) })
    renderDashboard()
    expect(await headline()).toBe('You broke even this year.')
    expect(screen.queryByTestId('first-steps')).toBeNull()
    expect(screen.getByTestId('dashboard-insight')).toHaveTextContent('Nothing in the books for December yet.')
    expect(screen.getByTestId('month-story')).toBeInTheDocument()
  })

  it('treats months the server sends as nothing at all as no months', async () => {
    serve({ [MONTHS]: json(null), [CATEGORIES]: json(null) })
    renderDashboard()
    expect(await headline()).toBe('You broke even this year.')
  })

  it('shows the server’s reason when the books do not load, and asks again only for what failed', async () => {
    const server = serve({ [MONTHS]: fail('The books are resting.', 500) })
    const { user } = renderDashboard()
    expect(await screen.findByRole('alert')).toHaveTextContent('The books are resting.')
    expect(screen.queryByTestId('dashboard-headline')).toBeNull()
    expect(screen.getByTestId('dashboard-greeting')).toBeInTheDocument()

    server.on({ [MONTHS]: json(PNL) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await headline()).toBe('You made $2,176.12 this year.')
    expect(server.calls(MONTHS)).toHaveLength(2)
    expect(server.calls(CATEGORIES)).toHaveLength(1)
    expect(server.calls(ACTIVITIES)).toHaveLength(1)
    expect(server.calls(SUMMARY)).toHaveLength(1)
  })

  it('says so when the log or the count of entries does not load', async () => {
    serve({ [ACTIVITIES]: fail('The log is resting.', 500) })
    renderDashboard()
    expect(await screen.findByRole('alert')).toHaveTextContent('The log is resting.')
  })

  it('writes money the way the business does', async () => {
    serve()
    renderScreen(<DashboardScreen />, { route: '/', money: { currency: 'GBP', locale: 'en-GB' } })
    expect(await headline()).toBe('You made £2,176.12 this year.')
  })

  it('counts the year by the calendar on the wall, on its first day too', async () => {
    vi.setSystemTime(new Date(2027, 0, 1, 0, 5))
    const server = serve({ [MONTHS]: json([{ date: '2026-12', income: 900, expense: -100, profit: 800 }, { date: '2027-01', income: 50, expense: 0, profit: 50 }]) })
    renderDashboard()
    expect(await headline()).toBe('You made $50.00 this year.')
    expect(server.calls(MONTHS)[0].query).toMatchObject({ start: '2026-01-01', end: '2027-12-31' })
    expect(server.calls(CATEGORIES)[0].query).toMatchObject({ start: '2027-01-01', end: '2027-12-31' })
    expect(screen.getByTestId('dashboard-insight')).toHaveTextContent('January is $50 ahead so far. December ended $800 ahead.')
  })
})
