//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OFFLINE_ERROR, saveBlob } from '../../lib/api'
import { downloadCsv } from '../../lib/csv'
import { renderScreen, TEST_ME, type Rendered } from '../../test/render'
import { fail, failFields, json, mockServer, page, type Handler, type Reply } from '../../test/server'
import { IncomeStatementScreen } from './IncomeStatementScreen'

// The files a browser would save are caught here, so a test can read what would have been in them.
vi.mock('../../lib/csv', async (original) => ({ ...(await original<typeof import('../../lib/csv')>()), downloadCsv: vi.fn() }))
vi.mock('../../lib/api', async (original) => ({ ...(await original<typeof import('../../lib/api')>()), saveBlob: vi.fn() }))

const ME = 'GET /oauth/me'
const REPORT = 'GET /api/v3/1/reports/pnl-category'
const CATEGORIES = 'GET /api/v3/1/categories'
const PDF = 'GET /api/v3/1/reports/income-statement'

/** The category report as the server sends it: by name, unrounded, expenses below zero. */
const ROWS = [
  { name: 'Consulting', amount: 3851.6000000000004 },
  { name: 'Rent', amount: -2400 },
  { name: 'Sales', amount: 9000 },
  { name: 'Software', amount: -1243.7 },
]

/** The categories as the server lists them, with the kind as its number. */
const KINDS = [
  { id: 1, name: 'Consulting', type: '2' },
  { id: 2, name: 'Rent', type: '1' },
  { id: 3, name: 'Sales', type: '2' },
  { id: 4, name: 'Software', type: '1' },
  { id: 5, name: 'Supplies', type: '1' },
]

/** A PDF as the server answers with one. */
function pdfReply(): Reply {
  return { status: 200, body: new Blob(['%PDF-1.4 statement'], { type: 'application/pdf' }) }
}

/** Stands in for the server with a full statement, changed by what a test passes. */
function serve(routes: Record<string, Handler> = {}) {
  return mockServer({ [ME]: json(TEST_ME), [REPORT]: json(ROWS), [CATEGORIES]: page(KINDS), ...routes })
}

/** Draws the screen at an address. */
function renderStatement(route = '/reports/income-statement') {
  return renderScreen(<IncomeStatementScreen />, { route, path: '/reports/income-statement' })
}

/** Returns the statement on screen, not the copy that waits for paper. */
function paper(rendered: Rendered) {
  return within(within(rendered.container).getByTestId('statement'))
}

/** Waits for the statement on screen. */
async function loaded(rendered: Rendered) {
  await waitFor(() => expect(within(rendered.container).getByTestId('statement')).toBeInTheDocument())
  return paper(rendered)
}

describe('IncomeStatementScreen', () => {
  beforeEach(() => {
    // Only the clock is held still, so "this year so far" is the same days on every run.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 29, 15) })
    vi.mocked(downloadCsv).mockClear()
    vi.mocked(saveBlob).mockClear()
  })

  it('says it is adding up while the statement is on its way', () => {
    serve({ [REPORT]: () => new Promise<Reply>(() => {}) })
    renderStatement()
    expect(screen.getByText('Adding it up…')).toBeInTheDocument()
    expect(screen.getByTestId('statement-pdf')).toBeDisabled()
    expect(screen.getByTestId('statement-csv')).toBeDisabled()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Income Statement')
    expect(screen.getByTestId('back')).toHaveAttribute('href', '/reports')
    expect(document.title).toBe('Skyclerk | Income Statement')
  })

  it('asks for this year so far, both days included', async () => {
    const server = serve()
    await loaded(renderStatement())
    expect(server.calls(REPORT)).toHaveLength(1)
    expect(server.calls(REPORT)[0].query).toEqual({ start: '2026-01-01', end: '2026-12-29', sort: 'asc' })
    expect(screen.getByLabelText('From')).toHaveValue('2026-01-01')
    expect(screen.getByLabelText('To')).toHaveValue('2026-12-29')
  })

  it('shows whose statement it is, the two halves with their totals, and the profit', async () => {
    serve()
    const rendered = renderStatement()
    const statement = await loaded(rendered)
    expect(statement.getByRole('heading', { name: 'Hilltop Bakery' })).toBeInTheDocument()
    expect(statement.getByText('Jan 1, 2026 – Dec 29, 2026')).toBeInTheDocument()
    const income = within(statement.getByTestId('statement-income'))
    expect(income.getAllByTestId('statement-line').map((line) => line.textContent)).toEqual(['Consulting$3,851.60', 'Sales$9,000.00'])
    expect(income.getByTestId('statement-total')).toHaveTextContent('Total income$12,851.60')
    const expenses = within(statement.getByTestId('statement-expenses'))
    expect(expenses.getAllByTestId('statement-line').map((line) => line.textContent)).toEqual(['Rent$2,400.00', 'Software$1,243.70'])
    expect(expenses.getByTestId('statement-total')).toHaveTextContent('Total expenses$3,643.70')
    expect(statement.getByTestId('statement-profit')).toHaveTextContent('Profit$9,207.90')
  })

  it('puts the result in the hero, with both totals', async () => {
    serve()
    await loaded(renderStatement())
    const summary = within(screen.getByTestId('statement-summary'))
    expect(summary.getByRole('img', { name: '$9,207.90' })).toBeInTheDocument()
    expect(summary.getByText('profit')).toBeInTheDocument()
    expect(summary.getByText('$12,851.60')).toHaveClass('text-in')
    expect(summary.getByText('$3,643.70')).toHaveClass('text-out')
  })

  it('calls a result below zero a loss', async () => {
    serve({ [REPORT]: json([{ name: 'Sales', amount: 100 }, { name: 'Rent', amount: -2400 }]) })
    const statement = await loaded(renderStatement())
    expect(statement.getByTestId('statement-profit')).toHaveTextContent('Loss−$2,300.00')
    const summary = within(screen.getByTestId('statement-summary'))
    expect(summary.getByRole('img', { name: '−$2,300.00' })).toBeInTheDocument()
    expect(summary.getByText('loss')).toBeInTheDocument()
  })

  it('files a refund under its own expense category, as the PDF does', async () => {
    serve({ [REPORT]: json([{ name: 'Sales', amount: 500 }, { name: 'Supplies', amount: 20 }]) })
    const statement = await loaded(renderStatement())
    expect(within(statement.getByTestId('statement-income')).getAllByTestId('statement-line').map((line) => line.textContent)).toEqual(['Sales$500.00'])
    expect(within(statement.getByTestId('statement-expenses')).getAllByTestId('statement-line').map((line) => line.textContent)).toEqual(['Supplies−$20.00'])
    expect(statement.getByTestId('statement-profit')).toHaveTextContent('Profit$520.00')
  })

  it('rounds each line to cents and adds the rounded lines up, as the PDF does', async () => {
    serve({ [REPORT]: json([{ name: 'Consulting', amount: 0.125 }, { name: 'Sales', amount: 0.125 }]) })
    const statement = await loaded(renderStatement())
    expect(within(statement.getByTestId('statement-income')).getByTestId('statement-total')).toHaveTextContent('Total income$0.26')
  })

  it('still shows the statement when the categories do not load, filed by the sign of each amount', async () => {
    serve({ [CATEGORIES]: fail('No categories today.', 500) })
    const statement = await loaded(renderStatement())
    expect(statement.getByTestId('statement-profit')).toHaveTextContent('Profit$9,207.90')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says so when nothing falls in the range, and has nothing to save or print', async () => {
    serve({ [REPORT]: json([]) })
    const { user } = renderStatement()
    const empty = within(await screen.findByTestId('statement-empty'))
    expect(empty.getByRole('heading', { name: 'Nothing in this range' })).toBeInTheDocument()
    expect(empty.getByText('No entries fall between these two days. Try other dates.')).toBeInTheDocument()
    expect(screen.queryByTestId('statement')).toBeNull()
    expect(screen.queryByTestId('statement-summary')).toBeNull()
    expect(screen.queryByTestId('statement-print')).toBeNull()
    expect(screen.getByTestId('statement-pdf')).toBeDisabled()
    expect(screen.getByTestId('statement-csv')).toBeDisabled()
    await user.click(screen.getByTestId('statement-csv'))
    expect(downloadCsv).not.toHaveBeenCalled()
  })

  it('shows the server’s reason when the statement does not load, and loads it on a second try', async () => {
    const server = serve({ [REPORT]: fail('Reports are resting.', 500) })
    const rendered = renderStatement()
    expect(await screen.findByRole('alert')).toHaveTextContent('Reports are resting.')
    expect(screen.getByTestId('statement-pdf')).toBeDisabled()
    expect(screen.getByLabelText('From')).toBeInTheDocument()

    server.on({ [REPORT]: json(ROWS) })
    await rendered.user.click(screen.getByRole('button', { name: 'Try again' }))
    await loaded(rendered)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('opens the days the address names', async () => {
    const server = serve()
    await loaded(renderStatement('/reports/income-statement?start=2028-02-01&end=2028-02-29'))
    expect(server.calls(REPORT)[0].query).toMatchObject({ start: '2028-02-01', end: '2028-02-29' })
    expect(screen.getAllByText('Feb 1, 2028 – Feb 29, 2028').length).toBeGreaterThan(0)
  })

  it('asks again when a day is picked, and keeps the days in the address', async () => {
    const server = serve()
    const rendered = renderStatement()
    await loaded(rendered)
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-03-01' } })
    await waitFor(() => expect(server.calls(REPORT)).toHaveLength(2))
    expect(server.calls(REPORT)[1].query).toMatchObject({ start: '2026-03-01', end: '2026-12-29' })
    expect(rendered.location()).toBe('/reports/income-statement?start=2026-03-01')

    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-03-31' } })
    await waitFor(() => expect(server.calls(REPORT)).toHaveLength(3))
    expect(server.calls(REPORT)[2].query).toMatchObject({ start: '2026-03-01', end: '2026-03-31' })
    expect(rendered.location()).toBe('/reports/income-statement?start=2026-03-01&end=2026-03-31')
  })

  it('asks for a quick range when its word is chosen', async () => {
    const server = serve()
    const rendered = renderStatement()
    await loaded(rendered)
    await rendered.user.click(screen.getByRole('tab', { name: 'Nov' }))
    await waitFor(() => expect(server.calls(REPORT)).toHaveLength(2))
    expect(server.calls(REPORT)[1].query).toMatchObject({ start: '2026-11-01', end: '2026-11-30' })
    expect(rendered.location()).toBe('/reports/income-statement?start=2026-11-01&end=2026-11-30')
  })

  it('keeps the statement of the days before, dimmed and not for saving, until the new one arrives', async () => {
    let release: (reply: Reply) => void = () => {}
    serve({ [REPORT]: (request) => (request.query.start === '2026-01-01' ? json(ROWS) : new Promise<Reply>((resolve) => (release = resolve))) })
    const rendered = renderStatement()
    await loaded(rendered)
    await rendered.user.click(screen.getByRole('tab', { name: 'Nov' }))
    await waitFor(() => expect(screen.getByTestId('statement-pdf')).toBeDisabled())
    expect(screen.getByTestId('statement-csv')).toBeDisabled()
    expect(paper(rendered).getByTestId('statement-profit')).toHaveTextContent('Profit$9,207.90')
    expect(screen.queryByTestId('statement-print')).toBeNull()

    release(json([{ name: 'Sales', amount: 700 }]))
    await waitFor(() => expect(paper(rendered).getByTestId('statement-profit')).toHaveTextContent('Profit$700.00'))
    expect(screen.getByTestId('statement-pdf')).toBeEnabled()
  })

  it('saves the PDF of the days on screen under the server’s name for it', async () => {
    const server = serve({ [PDF]: pdfReply() })
    const rendered = renderStatement()
    await loaded(rendered)
    await rendered.user.click(screen.getByRole('button', { name: 'PDF' }))
    await waitFor(() => expect(saveBlob).toHaveBeenCalledOnce())
    const [blob, filename] = vi.mocked(saveBlob).mock.calls[0]
    expect(filename).toBe('income-statement-2026-01-01-to-2026-12-29.pdf')
    expect(blob.type).toBe('application/pdf')
    expect(await blob.text()).toBe('%PDF-1.4 statement')
    // The file covers the same days the figures on screen were asked for.
    expect(server.calls(PDF)[0].query).toEqual({ start: '2026-01-01', end: '2026-12-29' })
    expect(server.calls(REPORT)[0].query).toMatchObject(server.calls(PDF)[0].query)
    expect(screen.queryByTestId('dialog')).toBeNull()
  })

  it('asks for the PDF of the days that were picked', async () => {
    const server = serve({ [PDF]: pdfReply() })
    const rendered = renderStatement('/reports/income-statement?start=2026-11-01&end=2026-11-30')
    await loaded(rendered)
    await rendered.user.click(screen.getByTestId('statement-pdf'))
    await waitFor(() => expect(saveBlob).toHaveBeenCalledOnce())
    expect(server.calls(PDF)[0].query).toEqual({ start: '2026-11-01', end: '2026-11-30' })
    expect(vi.mocked(saveBlob).mock.calls[0][1]).toBe('income-statement-2026-11-01-to-2026-11-30.pdf')
  })

  it('shows the PDF button as busy while the file is on its way, and asks only once', async () => {
    let release: (reply: Reply) => void = () => {}
    const server = serve({ [PDF]: () => new Promise<Reply>((resolve) => (release = resolve)) })
    const rendered = renderStatement()
    await loaded(rendered)
    await rendered.user.click(screen.getByTestId('statement-pdf'))
    await waitFor(() => expect(screen.getByTestId('statement-pdf')).toHaveAttribute('aria-busy', 'true'))
    expect(screen.getByTestId('statement-pdf')).toBeDisabled()
    expect(screen.getByTestId('statement-csv')).toBeDisabled()
    await rendered.user.click(screen.getByTestId('statement-pdf'))
    expect(server.calls(PDF)).toHaveLength(1)

    release(pdfReply())
    await waitFor(() => expect(saveBlob).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.getByTestId('statement-pdf')).toBeEnabled())
    expect(screen.getByTestId('statement-pdf')).toHaveTextContent('PDF')
    expect(screen.getByTestId('statement-csv')).toBeEnabled()
  })

  it('shows the server’s own reason when the PDF is refused, and saves nothing', async () => {
    serve({ [PDF]: failFields({ end: 'The end date must be on or after the start date.' }) })
    const rendered = renderStatement()
    await loaded(rendered)
    await rendered.user.click(screen.getByTestId('statement-pdf'))
    expect(await screen.findByTestId('dialog-title')).toHaveTextContent('The PDF was not created')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('The end date must be on or after the start date.')
    expect(saveBlob).not.toHaveBeenCalled()

    await rendered.user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(screen.queryByTestId('dialog')).toBeNull())
    expect(screen.getByTestId('statement-pdf')).toBeEnabled()
  })

  it('shows the server’s reason when the PDF could not be made, and can try again', async () => {
    const server = serve({ [PDF]: failFields({ system: 'Unable to create the income statement.' }, 500) })
    const rendered = renderStatement()
    await loaded(rendered)
    await rendered.user.click(screen.getByTestId('statement-pdf'))
    expect(await screen.findByTestId('dialog-message')).toHaveTextContent('Unable to create the income statement.')
    await rendered.user.click(screen.getByTestId('dialog-confirm'))

    server.on({ [PDF]: pdfReply() })
    await rendered.user.click(screen.getByTestId('statement-pdf'))
    await waitFor(() => expect(saveBlob).toHaveBeenCalledOnce())
  })

  it('says so when the server cannot be reached for the PDF', async () => {
    serve({
      [PDF]: () => {
        throw new TypeError('Failed to fetch')
      },
    })
    const rendered = renderStatement()
    await loaded(rendered)
    await rendered.user.click(screen.getByTestId('statement-pdf'))
    expect(await screen.findByTestId('dialog-message')).toHaveTextContent(OFFLINE_ERROR)
    expect(saveBlob).not.toHaveBeenCalled()
  })

  it('does not save a page of the app as a PDF', async () => {
    serve({ [PDF]: { status: 200, body: new Blob(['<!doctype html>'], { type: 'text/html' }) } })
    const rendered = renderStatement()
    await loaded(rendered)
    await rendered.user.click(screen.getByTestId('statement-pdf'))
    expect(await screen.findByTestId('dialog-message')).toHaveTextContent('We could not create your PDF. Please try again.')
    expect(saveBlob).not.toHaveBeenCalled()
  })

  it('exports the lines on screen with their totals, under a name that says which days', async () => {
    serve()
    const rendered = renderStatement()
    await loaded(rendered)
    await rendered.user.click(screen.getByRole('button', { name: 'CSV' }))
    expect(downloadCsv).toHaveBeenCalledExactlyOnceWith('skyclerk-income-statement-2026-01-01-to-2026-12-29.csv', [
      ['Section', 'Category', 'Amount'],
      ['Income', 'Consulting', 3851.6],
      ['Income', 'Sales', 9000],
      ['Income', 'Total income', 12851.6],
      ['Expenses', 'Rent', 2400],
      ['Expenses', 'Software', 1243.7],
      ['Expenses', 'Total expenses', 3643.7],
      ['Profit', '', 9207.9],
    ])
  })

  it('prints the statement alone, from a sheet made for paper', async () => {
    serve()
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const rendered = renderStatement()
    await loaded(rendered)
    const sheet = within(screen.getByTestId('statement-print-sheet'))
    expect(sheet.getByText('Hilltop Bakery')).toBeInTheDocument()
    expect(sheet.getByText('Income Statement, Jan 1, 2026 – Dec 29, 2026')).toBeInTheDocument()
    expect(sheet.getByTestId('statement-profit')).toHaveTextContent('Profit$9,207.90')

    await rendered.user.click(screen.getByRole('button', { name: 'Print this statement' }))
    expect(print).toHaveBeenCalledOnce()
    print.mockRestore()
  })

  it('writes money the way the business does', async () => {
    serve()
    const rendered = renderScreen(<IncomeStatementScreen />, { route: '/reports/income-statement', money: { currency: 'EUR', locale: 'de-DE' } })
    const statement = await loaded(rendered)
    expect(statement.getByTestId('statement-profit')).toHaveTextContent(/9\.207,90\s€/)
  })
})
