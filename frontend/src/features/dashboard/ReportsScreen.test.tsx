//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { downloadCsv } from '../../lib/csv'
import { renderScreen } from '../../test/render'
import { fail, json, mockServer, type Reply } from '../../test/server'
import { ReportsScreen } from './ReportsScreen'

// The file a browser would save is caught here, so a test can read what would have been in it.
vi.mock('../../lib/csv', async (original) => ({ ...(await original<typeof import('../../lib/csv')>()), downloadCsv: vi.fn() }))

const BY_CATEGORY = 'GET /api/v3/1/reports/pnl-category'
const BY_LABEL = 'GET /api/v3/1/reports/pnl-label'
const INCOME = 'GET /api/v3/1/reports/income-by-contact'
const EXPENSES = 'GET /api/v3/1/reports/expenses-by-contact'

/** The category report as the server sends it: by name, unrounded, expenses below zero. */
const CATEGORIES = [
  { name: 'Consulting', amount: 3851.6000000000004 },
  { name: 'Rent', amount: -2400 },
  { name: 'Sales', amount: 9000 },
  { name: 'Software', amount: -1243.7 },
]

/** Draws the screen at an address. */
function renderReports(route = '/reports') {
  return renderScreen(<ReportsScreen />, { route, path: '/reports' })
}

/** Returns the rows of the table as "name amount". */
function tableRows(): string[] {
  return within(screen.getByTestId('report-table'))
    .getAllByTestId('report-row')
    .map((row) => row.textContent ?? '')
}

describe('ReportsScreen', () => {
  beforeEach(() => {
    // Only the clock is held still, so "this year so far" is the same days on every run.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 29, 15) })
    vi.mocked(downloadCsv).mockClear()
  })

  it('says it is adding up while the report is on its way', () => {
    mockServer({ [BY_CATEGORY]: () => new Promise<Reply>(() => {}) })
    renderReports()
    expect(screen.getByText('Adding it up…')).toBeInTheDocument()
    expect(screen.getByTestId('report-export')).toBeDisabled()
    expect(document.title).toBe('Skyclerk | Reports')
  })

  it('opens on profit and loss by category for this year so far', async () => {
    const server = mockServer({ [BY_CATEGORY]: json(CATEGORIES) })
    renderReports()
    await screen.findByTestId('report-table')
    expect(server.requests).toHaveLength(1)
    expect(server.calls(BY_CATEGORY)[0].query).toEqual({ start: '2026-01-01', end: '2026-12-29', sort: 'asc' })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Where the money went.')
    expect(screen.getByRole('button', { name: 'Report: Profit & Loss by Category' })).toBeInTheDocument()
    expect(screen.getByLabelText('From')).toHaveValue('2026-01-01')
    expect(screen.getByLabelText('To')).toHaveValue('2026-12-29')
    expect(screen.getByTestId('back')).toHaveAttribute('href', '/')
  })

  it('lists the rows, gains then losses, largest first, with the total under them', async () => {
    mockServer({ [BY_CATEGORY]: json(CATEGORIES) })
    renderReports()
    const table = within(await screen.findByTestId('report-table'))
    expect(tableRows()).toEqual(['Sales+$9,000.00', 'Consulting+$3,851.60', 'Rent−$2,400.00', 'Software−$1,243.70'])
    expect(table.getByRole('heading', { name: 'Category' })).toBeInTheDocument()
    expect(table.getByText('Amount')).toBeInTheDocument()
    expect(table.getByText('4')).toBeInTheDocument()
    expect(table.getByTestId('report-total')).toHaveTextContent('Profit$9,207.90')
  })

  it('draws the rows as bars and reads the total out above them', async () => {
    mockServer({ [BY_CATEGORY]: json(CATEGORIES) })
    const { user } = renderReports()
    const chart = within(await screen.findByTestId('report-chart'))
    expect(chart.getAllByTestId('report-bar')).toHaveLength(4)
    expect(chart.getByTestId('report-chart-name')).toHaveTextContent('Profit')
    await user.click(chart.getByRole('button', { name: 'Rent: −$2,400.00' }))
    expect(chart.getByTestId('report-chart-name')).toHaveTextContent('Rent')
  })

  it('says so when nothing falls in the range, and has nothing to export', async () => {
    mockServer({ [BY_CATEGORY]: json([]) })
    const { user } = renderReports()
    const empty = within(await screen.findByTestId('report-empty'))
    expect(empty.getByRole('heading', { name: 'Nothing in this range' })).toBeInTheDocument()
    expect(empty.getByText('No entries fall between these two days. Try other dates.')).toBeInTheDocument()
    expect(screen.queryByTestId('report-table')).toBeNull()
    expect(screen.queryByTestId('report-chart')).toBeNull()
    expect(screen.getByTestId('report-export')).toBeDisabled()
    await user.click(screen.getByTestId('report-export'))
    expect(downloadCsv).not.toHaveBeenCalled()
  })

  it('treats a report the server sends as nothing at all as empty', async () => {
    mockServer({ [BY_CATEGORY]: json(null) })
    renderReports()
    expect(await screen.findByTestId('report-empty')).toBeInTheDocument()
  })

  it('shows the server’s reason when the report does not load, and loads it on a second try', async () => {
    const server = mockServer({ [BY_CATEGORY]: fail('Reports are resting.', 500) })
    const { user } = renderReports()
    expect(await screen.findByRole('alert')).toHaveTextContent('Reports are resting.')
    expect(screen.getByTestId('report-export')).toBeDisabled()
    // The dates and the picker stay, so another range can be tried.
    expect(screen.getByLabelText('From')).toBeInTheDocument()

    server.on({ [BY_CATEGORY]: json(CATEGORIES) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('report-table')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('offers the four reports and puts the choice in the address', async () => {
    const server = mockServer({ [BY_CATEGORY]: json(CATEGORIES), [INCOME]: json([{ name: 'Acme Design', amount: 420 }, { name: 'Birch & Co', amount: 1800.5 }]) })
    const { user, location } = renderReports()
    await screen.findByTestId('report-table')
    await user.click(screen.getByRole('button', { name: 'Report: Profit & Loss by Category' }))
    const picker = within(await screen.findByTestId('picker'))
    expect(picker.getAllByRole('radio').map((option) => option.textContent)).toEqual(['Income by Contact', 'Expense by Contact', 'Profit & Loss by Label', 'Profit & Loss by Category'])
    expect(picker.getByRole('radio', { name: 'Profit & Loss by Category' })).toBeChecked()

    await user.click(picker.getByRole('radio', { name: 'Income by Contact' }))
    await waitFor(() => expect(location()).toBe('/reports?report=income'))
    await waitFor(() => expect(tableRows()).toEqual(['Birch & Co+$1,800.50', 'Acme Design+$420.00']))
    expect(server.calls(INCOME)[0].query).toEqual({ start: '2026-01-01', end: '2026-12-29', sort: 'asc' })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Who paid you.')
    expect(screen.getByRole('button', { name: 'Report: Income by Contact' })).toBeInTheDocument()
    expect(within(screen.getByTestId('report-table')).getByRole('heading', { name: 'Contact' })).toBeInTheDocument()
    expect(screen.getByTestId('report-total')).toHaveTextContent('Total income$2,220.50')
  })

  it('goes back to the address without a report for the one it opens on', async () => {
    mockServer({ [BY_CATEGORY]: json(CATEGORIES), [EXPENSES]: json([{ name: 'Landlord', amount: -2400 }]) })
    const { user, location } = renderReports('/reports?report=expense&start=2026-11-01&end=2026-11-30')
    await screen.findByTestId('report-table')
    await user.click(screen.getByRole('button', { name: 'Report: Expense by Contact' }))
    await user.click(within(await screen.findByTestId('picker')).getByRole('radio', { name: 'Profit & Loss by Category' }))
    await waitFor(() => expect(location()).toBe('/reports?start=2026-11-01&end=2026-11-30'))
  })

  it('changes nothing when the picker is closed without a choice', async () => {
    const server = mockServer({ [BY_CATEGORY]: json(CATEGORIES) })
    const { user, location } = renderReports()
    await screen.findByTestId('report-table')
    await user.click(screen.getByRole('button', { name: 'Report: Profit & Loss by Category' }))
    await screen.findByTestId('picker')
    await user.click(screen.getByTestId('picker-cancel'))
    await waitFor(() => expect(screen.queryByTestId('picker')).toBeNull())
    expect(location()).toBe('/reports')
    expect(server.requests).toHaveLength(1)
  })

  it('opens the report and the days the address names', async () => {
    const server = mockServer({ [EXPENSES]: json([{ name: 'Landlord', amount: -2400 }, { name: 'Home Depot', amount: -84.12 }]) })
    renderReports('/reports?report=expense&start=2026-11-01&end=2026-11-30')
    await screen.findByTestId('report-table')
    expect(server.requests).toHaveLength(1)
    expect(server.calls(EXPENSES)[0].query).toEqual({ start: '2026-11-01', end: '2026-11-30', sort: 'asc' })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Who you paid.')
    expect(tableRows()).toEqual(['Landlord−$2,400.00', 'Home Depot−$84.12'])
    expect(screen.getByTestId('report-total')).toHaveTextContent('Total expenses−$2,484.12')
    expect(screen.getByRole('tab', { name: 'Nov' })).toHaveAttribute('aria-selected', 'true')
  })

  it('shows labels without a total, since one entry can count under two labels', async () => {
    const server = mockServer({ [BY_LABEL]: json([{ name: 'Online', amount: 1200 }, { name: 'Shop', amount: -500 }]) })
    renderReports('/reports?report=label')
    await screen.findByTestId('report-table')
    expect(server.calls(BY_LABEL)).toHaveLength(1)
    expect(tableRows()).toEqual(['Online+$1,200.00', 'Shop−$500.00'])
    expect(screen.queryByTestId('report-total')).toBeNull()
    expect(within(screen.getByTestId('report-table')).getByRole('heading', { name: 'Label' })).toBeInTheDocument()
  })

  it('opens the category report for a report the address names wrongly', async () => {
    const server = mockServer({ [BY_CATEGORY]: json(CATEGORIES) })
    renderReports('/reports?report=nonsense')
    await screen.findByTestId('report-table')
    expect(server.calls(BY_CATEGORY)).toHaveLength(1)
  })

  it('asks again when a day is picked, and keeps the days in the address', async () => {
    const server = mockServer({ [BY_CATEGORY]: json(CATEGORIES) })
    const { location } = renderReports()
    await screen.findByTestId('report-table')
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-03-01' } })
    await waitFor(() => expect(server.calls(BY_CATEGORY)).toHaveLength(2))
    expect(server.calls(BY_CATEGORY)[1].query).toMatchObject({ start: '2026-03-01', end: '2026-12-29' })
    expect(location()).toBe('/reports?start=2026-03-01')

    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-03-31' } })
    await waitFor(() => expect(server.calls(BY_CATEGORY)).toHaveLength(3))
    expect(server.calls(BY_CATEGORY)[2].query).toMatchObject({ start: '2026-03-01', end: '2026-03-31' })
    expect(location()).toBe('/reports?start=2026-03-01&end=2026-03-31')
  })

  it('asks for a quick range when its word is chosen', async () => {
    const server = mockServer({ [BY_CATEGORY]: json(CATEGORIES) })
    const { user, location } = renderReports()
    await screen.findByTestId('report-table')
    await user.click(screen.getByRole('tab', { name: '2025' }))
    await waitFor(() => expect(server.calls(BY_CATEGORY)).toHaveLength(2))
    expect(server.calls(BY_CATEGORY)[1].query).toMatchObject({ start: '2025-01-01', end: '2025-12-31' })
    expect(location()).toBe('/reports?start=2025-01-01&end=2025-12-31')
  })

  it('keeps the rows of the days before, dimmed and not for export, until the new ones arrive', async () => {
    let release: (reply: Reply) => void = () => {}
    mockServer({
      [BY_CATEGORY]: (request) => (request.query.start === '2026-01-01' ? json(CATEGORIES) : new Promise<Reply>((resolve) => (release = resolve))),
    })
    const { user } = renderReports()
    const table = await screen.findByTestId('report-table')
    expect(table.parentElement).toHaveAttribute('aria-busy', 'false')

    await user.click(screen.getByRole('tab', { name: 'Nov' }))
    await waitFor(() => expect(screen.getByTestId('report-table').parentElement).toHaveAttribute('aria-busy', 'true'))
    expect(tableRows()).toHaveLength(4)
    expect(screen.getByTestId('report-export')).toBeDisabled()

    release(json([{ name: 'Sales', amount: 700 }]))
    await waitFor(() => expect(tableRows()).toEqual(['Sales+$700.00']))
    expect(screen.getByTestId('report-table').parentElement).toHaveAttribute('aria-busy', 'false')
    expect(screen.getByTestId('report-export')).toBeEnabled()
  })

  it('does not show one report’s rows under another report’s name', async () => {
    mockServer({ [BY_CATEGORY]: json(CATEGORIES), [BY_LABEL]: () => new Promise<Reply>(() => {}) })
    const { user } = renderReports()
    await screen.findByTestId('report-table')
    await user.click(screen.getByRole('button', { name: 'Report: Profit & Loss by Category' }))
    await user.click(within(await screen.findByTestId('picker')).getByRole('radio', { name: 'Profit & Loss by Label' }))
    expect(await screen.findByText('Adding it up…')).toBeInTheDocument()
    expect(screen.queryByTestId('report-table')).toBeNull()
  })

  it('exports the rows on screen under a name that says which report and which days', async () => {
    mockServer({ [BY_CATEGORY]: json(CATEGORIES) })
    const { user } = renderReports()
    await screen.findByTestId('report-table')
    await user.click(screen.getByRole('button', { name: 'Export to CSV' }))
    expect(downloadCsv).toHaveBeenCalledExactlyOnceWith('skyclerk-profit-and-loss-by-category-2026-01-01-to-2026-12-29.csv', [
      ['Category', 'Amount'],
      ['Sales', 9000],
      ['Consulting', 3851.6],
      ['Rent', -2400],
      ['Software', -1243.7],
    ])
  })

  it('exports the report and the days that were chosen', async () => {
    mockServer({ [EXPENSES]: json([{ name: '=HYPERLINK("x")', amount: -12.5 }, { name: '', amount: -1 }]) })
    const { user } = renderReports('/reports?report=expense&start=2028-02-01&end=2028-02-29')
    await screen.findByTestId('report-table')
    await user.click(screen.getByTestId('report-export'))
    // Amounts go out as numbers, so a spreadsheet can add them up; names go out as they are and the file writer makes them safe.
    expect(downloadCsv).toHaveBeenCalledExactlyOnceWith('skyclerk-expense-by-contact-2028-02-01-to-2028-02-29.csv', [
      ['Contact', 'Amount'],
      ['=HYPERLINK("x")', -12.5],
      ['No name', -1],
    ])
  })

  it('leads to the income statement', async () => {
    mockServer({ [BY_CATEGORY]: json(CATEGORIES) })
    renderReports()
    await screen.findByTestId('report-table')
    expect(screen.getByRole('link', { name: /Income Statement/ })).toHaveAttribute('href', '/reports/income-statement')
  })

  it('writes money the way the business does', async () => {
    mockServer({ [BY_CATEGORY]: json(CATEGORIES) })
    renderScreen(<ReportsScreen />, { route: '/reports', money: { currency: 'EUR', locale: 'de-DE' } })
    await screen.findByTestId('report-table')
    expect(screen.getByTestId('report-total')).toHaveTextContent(/9\.207,90\s€/)
  })
})
