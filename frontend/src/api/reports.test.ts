//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { signInForTest } from '../test/render'
import { fail, failFields, json, mockServer } from '../test/server'
import {
  fillPnlGaps,
  getExpensesByContact,
  getIncomeByContact,
  getIncomeStatementPdf,
  getPnl,
  getPnlByCategory,
  getPnlByLabel,
  getPnlCurrentYear,
  incomeStatementFilename,
  useExpensesByContact,
  useIncomeByContact,
  usePnl,
  usePnlByCategory,
  usePnlByLabel,
  usePnlCurrentYear,
} from './reports'
import { renderApiHook } from './testing'

const RANGE = { start: '2026-01-01', end: '2026-12-31' }

/** A row of zeros for a period. */
function zero(date: string) {
  return { date, income: 0, expense: 0, profit: 0 }
}

beforeEach(() => {
  signInForTest()
})

describe('getPnl', () => {
  it('asks by month, oldest first, unless told otherwise', async () => {
    const server = mockServer({ 'GET /api/v3/1/reports/pnl': json([{ date: '2026-08', income: 4200, expense: -1933.02, profit: 2266.98 }]) })
    const rows = await getPnl(RANGE)
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].query).toEqual({ start: '2026-01-01', end: '2026-12-31', group: 'month', sort: 'asc' })
    expect(rows).toEqual([{ date: '2026-08', income: 4200, expense: -1933.02, profit: 2266.98 }])
  })

  it.each(['month', 'quarter', 'year'] as const)('asks by %s', async (group) => {
    const server = mockServer({ 'GET /api/v3/1/reports/pnl': json([]) })
    await getPnl({ ...RANGE, group, sort: 'desc' })
    expect(server.requests[0].query).toEqual({ start: '2026-01-01', end: '2026-12-31', group, sort: 'desc' })
  })

  it('rounds the long tails the server leaves on sums', async () => {
    mockServer({ 'GET /api/v3/1/reports/pnl': json([{ date: '2026-08', income: 1200.1000000000001, expense: -1933.0199999999998, profit: -732.9199999999997 }]) })
    expect(await getPnl(RANGE)).toEqual([{ date: '2026-08', income: 1200.1, expense: -1933.02, profit: -732.92 }])
  })

  it('reads the null the server sends for "no entries" as no rows', async () => {
    mockServer({ 'GET /api/v3/1/reports/pnl': json(null) })
    expect(await getPnl(RANGE)).toEqual([])
  })

  it('adds the periods without entries when asked to', async () => {
    mockServer({ 'GET /api/v3/1/reports/pnl': json([{ date: '2026-02', income: 10, expense: 0, profit: 10 }]) })
    const rows = await getPnl({ start: '2026-01-15', end: '2026-03-02', fill: true })
    expect(rows).toEqual([zero('2026-01'), { date: '2026-02', income: 10, expense: 0, profit: 10 }, zero('2026-03')])
  })

  it('throws what the server said', async () => {
    mockServer({ 'GET /api/v3/1/reports/pnl': fail('Something went wrong.', 500) })
    await expect(getPnl(RANGE)).rejects.toMatchObject({ status: 500, message: 'Something went wrong.' })
  })
})

describe('fillPnlGaps', () => {
  it('fills every month of the range', () => {
    const rows = fillPnlGaps([], { start: '2025-11-20', end: '2026-02-01' })
    expect(rows.map((row) => row.date)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02'])
    expect(rows[0]).toEqual(zero('2025-11'))
  })

  it('fills every quarter of the range', () => {
    const rows = fillPnlGaps([{ date: '2026-Q1', income: 5, expense: -2, profit: 3 }], { start: '2025-08-10', end: '2026-05-01', group: 'quarter' })
    expect(rows.map((row) => row.date)).toEqual(['2025-Q3', '2025-Q4', '2026-Q1', '2026-Q2'])
    expect(rows[2]).toEqual({ date: '2026-Q1', income: 5, expense: -2, profit: 3 })
  })

  it('fills every year of the range', () => {
    expect(fillPnlGaps([], { start: '2024-06-01', end: '2026-01-01', group: 'year' }).map((row) => row.date)).toEqual(['2024', '2025', '2026'])
  })

  it('puts the newest period first when the report is sorted that way', () => {
    expect(fillPnlGaps([], { start: '2026-01-01', end: '2026-03-31', sort: 'desc' }).map((row) => row.date)).toEqual(['2026-03', '2026-02', '2026-01'])
  })

  it('keeps a row the server sent from outside the range', () => {
    const rows = fillPnlGaps([{ date: '2025-12', income: 1, expense: 0, profit: 1 }], { start: '2026-01-01', end: '2026-01-31' })
    expect(rows.map((row) => row.date)).toEqual(['2025-12', '2026-01'])
  })

  it('leaves the rows alone for a range it cannot read, a backwards one, or an endless one', () => {
    const rows = [{ date: '2026-02', income: 10, expense: 0, profit: 10 }]
    expect(fillPnlGaps(rows, { start: 'soon', end: '2026-03-01' })).toBe(rows)
    expect(fillPnlGaps(rows, { start: '2026-03-01', end: '2026-01-01' })).toBe(rows)
    expect(fillPnlGaps(rows, { start: '1800-01-01', end: '3000-01-01' })).toBe(rows)
  })
})

describe.each([
  ['getPnlByCategory', getPnlByCategory, '/reports/pnl-category'],
  ['getPnlByLabel', getPnlByLabel, '/reports/pnl-label'],
  ['getIncomeByContact', getIncomeByContact, '/reports/income-by-contact'],
  ['getExpensesByContact', getExpensesByContact, '/reports/expenses-by-contact'],
] as const)('%s', (_name, get, path) => {
  it('asks for the range sorted by name, A first, and rounds the amounts', async () => {
    const server = mockServer({ [`GET /api/v3/1${path}`]: json([{ name: 'Advertising', amount: -310.40000000000003 }, { name: 'Sales', amount: 5120 }]) })
    const rows = await get(RANGE)
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].path).toBe(`/api/v3/1${path}`)
    expect(server.requests[0].query).toEqual({ start: '2026-01-01', end: '2026-12-31', sort: 'asc' })
    expect(rows).toEqual([
      { name: 'Advertising', amount: -310.4 },
      { name: 'Sales', amount: 5120 },
    ])
  })

  it('can sort the other way', async () => {
    const server = mockServer({ [`GET /api/v3/1${path}`]: json([]) })
    await get({ ...RANGE, sort: 'desc' })
    expect(server.requests[0].query.sort).toBe('desc')
  })

  it('reads the null the server sends for "nothing" as no rows', async () => {
    mockServer({ [`GET /api/v3/1${path}`]: json(null) })
    expect(await get(RANGE)).toEqual([])
  })

  it('throws what the server said', async () => {
    mockServer({ [`GET /api/v3/1${path}`]: fail('Something went wrong.', 500) })
    await expect(get(RANGE)).rejects.toMatchObject({ status: 500 })
  })
})

describe('getPnlCurrentYear', () => {
  it('gets this year\'s profit, rounded', async () => {
    const server = mockServer({ 'GET /api/v3/1/reports/pnl-current-year': json({ year: 2026, value: 18422.170000000002 }) })
    expect(await getPnlCurrentYear()).toEqual({ year: 2026, value: 18422.17 })
    expect(server.requests[0].query).toEqual({})
  })

  it('reads an empty answer as zero', async () => {
    mockServer({ 'GET /api/v3/1/reports/pnl-current-year': json(null) })
    expect(await getPnlCurrentYear()).toEqual({ year: 0, value: 0 })
  })
})

describe('getIncomeStatementPdf', () => {
  it('gets the PDF for the range, with the sign-in, and names it like the server does', async () => {
    const server = mockServer({ 'GET /api/v3/1/reports/income-statement': { status: 200, body: new Blob(['%PDF-1.4 statement'], { type: 'application/pdf' }) } })
    const { blob, filename } = await getIncomeStatementPdf(RANGE)
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].query).toEqual({ start: '2026-01-01', end: '2026-12-31' })
    expect(server.requests[0].headers.Authorization).toBe('Bearer test-token')
    expect(blob.type).toBe('application/pdf')
    expect(await blob.text()).toBe('%PDF-1.4 statement')
    expect(filename).toBe('income-statement-2026-01-01-to-2026-12-31.pdf')
  })

  it('does not send a sort the caller happens to carry', async () => {
    const server = mockServer({ 'GET /api/v3/1/reports/income-statement': { status: 200, body: new Blob(['%PDF'], { type: 'application/pdf' }) } })
    await getIncomeStatementPdf({ ...RANGE, sort: 'desc' } as typeof RANGE)
    expect(server.requests[0].query).toEqual({ start: '2026-01-01', end: '2026-12-31' })
  })

  it('throws the server\'s own reason for refusing a range', async () => {
    mockServer({ 'GET /api/v3/1/reports/income-statement': failFields({ end: 'The end date must be on or after the start date.' }) })
    await expect(getIncomeStatementPdf({ start: '2026-12-31', end: '2026-01-01' })).rejects.toMatchObject({
      status: 400,
      message: 'The end date must be on or after the start date.',
      fields: { end: 'The end date must be on or after the start date.' },
    })
  })

  it('refuses a web page that came back with "OK", so it is not saved as a PDF', async () => {
    mockServer({ 'GET /api/v3/1/reports/income-statement': { status: 200, body: new Blob(['<!doctype html>'], { type: 'text/html' }) } })
    await expect(getIncomeStatementPdf(RANGE)).rejects.toMatchObject({ status: 500, message: 'We could not create your PDF. Please try again.' })
  })

  it('refuses an empty answer', async () => {
    mockServer({ 'GET /api/v3/1/reports/income-statement': { status: 200 } })
    await expect(getIncomeStatementPdf(RANGE)).rejects.toMatchObject({ message: 'We could not create your PDF. Please try again.' })
  })
})

describe('incomeStatementFilename', () => {
  it('names the file after its range', () => {
    expect(incomeStatementFilename({ start: '2026-01-01', end: '2026-03-31' })).toBe('income-statement-2026-01-01-to-2026-03-31.pdf')
  })
})

describe('the report hooks', () => {
  it('usePnl loads under a "reports" key', async () => {
    const server = mockServer({ 'GET /api/v3/1/reports/pnl': json([{ date: '2026', income: 1, expense: 0, profit: 1 }]) })
    const params = { ...RANGE, group: 'year' as const }
    const { result, client } = renderApiHook(() => usePnl(params))
    await waitFor(() => expect(result.current.data).toHaveLength(1))
    expect(server.requests[0].query.group).toBe('year')
    expect(client.getQueryData(['account', 1, 'reports', 'pnl', params])).toBeDefined()
  })

  it('the name reports and the year total each load under their own "reports" key', async () => {
    mockServer({
      'GET /api/v3/1/reports/pnl-category': json([{ name: 'Sales', amount: 1 }]),
      'GET /api/v3/1/reports/pnl-label': json([{ name: 'Shop', amount: 2 }]),
      'GET /api/v3/1/reports/income-by-contact': json([{ name: 'Acme', amount: 3 }]),
      'GET /api/v3/1/reports/expenses-by-contact': json([{ name: 'Home Depot', amount: -4 }]),
      'GET /api/v3/1/reports/pnl-current-year': json({ year: 2026, value: 5 }),
    })
    const { result, client } = renderApiHook(() => ({
      category: usePnlByCategory(RANGE),
      label: usePnlByLabel(RANGE),
      income: useIncomeByContact(RANGE),
      expenses: useExpensesByContact(RANGE),
      year: usePnlCurrentYear(),
    }))
    await waitFor(() => expect(Object.values(result.current).every((query) => query.isSuccess)).toBe(true))
    expect(result.current.category.data).toEqual([{ name: 'Sales', amount: 1 }])
    expect(result.current.label.data).toEqual([{ name: 'Shop', amount: 2 }])
    expect(result.current.income.data).toEqual([{ name: 'Acme', amount: 3 }])
    expect(result.current.expenses.data).toEqual([{ name: 'Home Depot', amount: -4 }])
    expect(result.current.year.data).toEqual({ year: 2026, value: 5 })
    for (const name of ['pnl-category', 'pnl-label', 'income-by-contact', 'expenses-by-contact']) {
      expect(client.getQueryData(['account', 1, 'reports', name, RANGE])).toBeDefined()
    }
    expect(client.getQueryData(['account', 1, 'reports', 'pnl-current-year'])).toBeDefined()
  })
})
