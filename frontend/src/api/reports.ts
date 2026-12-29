//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { api, ApiError } from '../lib/api'
import { parseDay } from '../lib/dates'
import { orEmpty, roundCents } from './normalize'
import { useAccountQuery, type ReadOptions } from './query'
import type { NameAmount, PnlCurrentYear, PnlPeriod } from './types'

/** How a profit and loss report is cut up. */
export type PnlGroup = 'month' | 'quarter' | 'year'

/** The days a report covers. Both are included, and both are written as "2026-01-31". */
export interface ReportRange {
  start: string
  end: string
  /** Oldest (or A) first by default. The name reports sort by name, never by amount. */
  sort?: 'asc' | 'desc'
}

/** What to ask the profit and loss report for. */
export interface PnlParams extends ReportRange {
  /** By month unless said otherwise. */
  group?: PnlGroup
  /** Adds a row of zeros for each period without entries, which the server leaves out. A chart needs them. */
  fill?: boolean
}

/** The most periods `fillPnlGaps` will make, so a range of centuries cannot make thousands of rows. */
const MAX_PERIODS = 600

/** What to say when the PDF that came back is not a PDF. */
const PDF_ERROR = 'We could not create your PDF. Please try again.'

/**
 * Names the period a month falls in, the way the server names its rows: "2026-08", "2026-Q3" or "2026".
 */
function periodName(year: number, month: number, group: PnlGroup): string {
  if (group === 'year') return String(year)
  if (group === 'quarter') return `${year}-Q${Math.floor(month / 3) + 1}`
  return `${year}-${String(month + 1).padStart(2, '0')}`
}

/**
 * Adds a row of zeros for every period of a range that has no entries, and keeps the rows in order.
 */
export function fillPnlGaps(rows: PnlPeriod[], { start, end, group = 'month', sort = 'asc' }: PnlParams): PnlPeriod[] {
  const from = parseDay(start)
  const to = parseDay(end)
  if (!from || !to || from > to) return rows
  const byName = new Map(rows.map((row) => [row.date, row]))
  const step = group === 'year' ? 12 : group === 'quarter' ? 3 : 1
  const first = from.getFullYear() * 12 + Math.floor(from.getMonth() / step) * step
  const last = to.getFullYear() * 12 + to.getMonth()
  if ((last - first) / step > MAX_PERIODS) return rows
  for (let at = first; at <= last; at += step) {
    const name = periodName(Math.floor(at / 12), at % 12, group)
    if (!byName.has(name)) byName.set(name, { date: name, income: 0, expense: 0, profit: 0 })
  }
  const filled = [...byName.values()].sort((a, b) => a.date.localeCompare(b.date))
  return sort === 'desc' ? filled.reverse() : filled
}

/**
 * Gets income, expense and profit for each month, quarter or year of a range.
 */
export async function getPnl(params: PnlParams): Promise<PnlPeriod[]> {
  const { start, end, group = 'month', sort = 'asc', fill = false } = params
  const raw = await api.get<PnlPeriod[] | null>('/reports/pnl', { query: { start, end, group, sort } })
  const rows = orEmpty(raw).map((row) => ({ date: row.date, income: roundCents(row.income), expense: roundCents(row.expense), profit: roundCents(row.profit) }))
  return fill ? fillPnlGaps(rows, params) : rows
}

/**
 * Gets one of the reports that give a name and an amount, with the amounts rounded to cents.
 */
async function getNameAmounts(path: string, { start, end, sort = 'asc' }: ReportRange): Promise<NameAmount[]> {
  const raw = await api.get<NameAmount[] | null>(path, { query: { start, end, sort } })
  return orEmpty(raw).map((row) => ({ name: row.name, amount: roundCents(row.amount) }))
}

/**
 * Gets the net amount of each category over a range.
 */
export function getPnlByCategory(range: ReportRange): Promise<NameAmount[]> {
  return getNameAmounts('/reports/pnl-category', range)
}

/**
 * Gets the net amount of each label over a range. An entry with two labels counts under both.
 */
export function getPnlByLabel(range: ReportRange): Promise<NameAmount[]> {
  return getNameAmounts('/reports/pnl-label', range)
}

/**
 * Gets the income from each contact over a range.
 */
export function getIncomeByContact(range: ReportRange): Promise<NameAmount[]> {
  return getNameAmounts('/reports/income-by-contact', range)
}

/**
 * Gets what was spent with each contact over a range. The amounts are below zero.
 */
export function getExpensesByContact(range: ReportRange): Promise<NameAmount[]> {
  return getNameAmounts('/reports/expenses-by-contact', range)
}

/**
 * Gets this year's profit so far.
 */
export async function getPnlCurrentYear(): Promise<PnlCurrentYear> {
  const raw = await api.get<Partial<PnlCurrentYear> | null>('/reports/pnl-current-year')
  return { year: Number(raw?.year) || 0, value: roundCents(raw?.value) }
}

/**
 * Names the income statement's PDF the way the server does. The browser cannot always read the name the
 * server sends, so it is built here.
 */
export function incomeStatementFilename({ start, end }: Pick<ReportRange, 'start' | 'end'>): string {
  return `income-statement-${start}-to-${end}.pdf`
}

/**
 * Gets the income statement for a range as a PDF, with the name to save it under. A refusal throws
 * with the server's own reason, such as an end date before the start date.
 */
export async function getIncomeStatementPdf(range: Pick<ReportRange, 'start' | 'end'>): Promise<{ blob: Blob; filename: string }> {
  const blob = await api.blob('/reports/income-statement', { query: { start: range.start, end: range.end } })
  // A wrong address answers with the app's own page and "OK", which must not be saved as a PDF.
  if (blob.size === 0 || /html|json/i.test(blob.type)) throw new ApiError(500, PDF_ERROR)
  return { blob, filename: incomeStatementFilename(range) }
}

/**
 * Income, expense and profit per period.
 */
export function usePnl(params: PnlParams, options?: ReadOptions) {
  return useAccountQuery(['reports', 'pnl', params], () => getPnl(params), options)
}

/**
 * The net amount of each category.
 */
export function usePnlByCategory(range: ReportRange, options?: ReadOptions) {
  return useAccountQuery(['reports', 'pnl-category', range], () => getPnlByCategory(range), options)
}

/**
 * The net amount of each label.
 */
export function usePnlByLabel(range: ReportRange, options?: ReadOptions) {
  return useAccountQuery(['reports', 'pnl-label', range], () => getPnlByLabel(range), options)
}

/**
 * The income from each contact.
 */
export function useIncomeByContact(range: ReportRange, options?: ReadOptions) {
  return useAccountQuery(['reports', 'income-by-contact', range], () => getIncomeByContact(range), options)
}

/**
 * What was spent with each contact.
 */
export function useExpensesByContact(range: ReportRange, options?: ReadOptions) {
  return useAccountQuery(['reports', 'expenses-by-contact', range], () => getExpensesByContact(range), options)
}

/**
 * This year's profit so far.
 */
export function usePnlCurrentYear(options?: ReadOptions) {
  return useAccountQuery(['reports', 'pnl-current-year'], getPnlCurrentYear, options)
}
