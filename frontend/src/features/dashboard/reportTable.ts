//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { NameAmount } from '../../api/types'
import type { CsvCell } from '../../lib/csv'
import { roundCents } from './periods'
import type { DayRange } from './ranges'

/** The four reports the Reports screen offers, as the address names them. */
export type ReportKind = 'category' | 'label' | 'income' | 'expense'

/** The reports in the order the picker lists them. */
export const REPORT_KINDS: ReportKind[] = ['income', 'expense', 'label', 'category']

/** What the screen needs to know about one report. */
interface ReportFacts {
  /** The report's name in the picker. */
  title: string
  /** The sentence in the hero, which says what question the report answers. */
  headline: string
  /** What a row is named after, which heads the table and the first column of the file. */
  nameTitle: string
  /** What the sum of the rows is called, or nothing when the rows do not add up to anything. */
  totalTitle: string | null
  /** The start of the exported file's name. */
  fileName: string
}

const FACTS: Record<ReportKind, ReportFacts> = {
  category: { title: 'Profit & Loss by Category', headline: 'Where the money went.', nameTitle: 'Category', totalTitle: 'Profit', fileName: 'skyclerk-profit-and-loss-by-category' },
  // An entry can carry several labels, so its amount is counted once per label and the rows have no honest sum.
  label: { title: 'Profit & Loss by Label', headline: 'Where the money went.', nameTitle: 'Label', totalTitle: null, fileName: 'skyclerk-profit-and-loss-by-label' },
  income: { title: 'Income by Contact', headline: 'Who paid you.', nameTitle: 'Contact', totalTitle: 'Total income', fileName: 'skyclerk-income-by-contact' },
  expense: { title: 'Expense by Contact', headline: 'Who you paid.', nameTitle: 'Contact', totalTitle: 'Total expenses', fileName: 'skyclerk-expense-by-contact' },
}

/**
 * Returns what the screen needs to know about a report.
 */
export function reportFacts(kind: ReportKind): ReportFacts {
  return FACTS[kind]
}

/**
 * Reads the report from the address. Anything unknown is the profit and loss by category, which the screen opens with.
 */
export function parseKind(value: string | null | undefined): ReportKind {
  return value === 'label' || value === 'income' || value === 'expense' ? value : 'category'
}

/** One report's rows, in the order the screen shows them. */
export interface ReportTable {
  kind: ReportKind
  /** Money that came in first, largest first, then money that went out, largest first. */
  rows: NameAmount[]
  /** The sum of the rows, or nothing when the report has none to show. */
  total: number | null
}

/**
 * Orders the server's rows, which come by name, and adds them up. Amounts are rounded to cents first, so the
 * total is the sum of what the rows show.
 */
export function buildTable(kind: ReportKind, rows: NameAmount[]): ReportTable {
  const clean = rows.map((row) => ({ name: row.name, amount: roundCents(row.amount) }))
  const gains = clean.filter((row) => row.amount >= 0).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name))
  const losses = clean.filter((row) => row.amount < 0).sort((a, b) => a.amount - b.amount || a.name.localeCompare(b.name))
  const total = FACTS[kind].totalTitle === null ? null : roundCents(clean.reduce((sum, row) => sum + row.amount, 0))
  return { kind, rows: [...gains, ...losses], total }
}

/** One bar of the chart. */
export interface ReportBar {
  name: string
  /** The amount as booked, below zero for money spent. */
  amount: number
  /** How long the bar is, from 0 to 1 of the chart's width. */
  share: number
}

/** How many bars the chart draws. With more rows it keeps the largest. */
export const BAR_LIMIT = 16

/**
 * Returns the bars of the chart: the rows of the table, or the largest of them when there are too many to read,
 * each as long as its share of the largest.
 */
export function buildBars(table: ReportTable, limit: number = BAR_LIMIT): ReportBar[] {
  const shown = table.rows.length <= limit ? table.rows : [...table.rows].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, limit)
  const top = Math.max(0, ...shown.map((row) => Math.abs(row.amount)))
  return table.rows.filter((row) => shown.includes(row)).map((row) => ({ name: row.name, amount: row.amount, share: top > 0 ? Math.abs(row.amount) / top : 0 }))
}

/**
 * Returns the line under the chart, which says how to read it and when it leaves rows out.
 */
export function chartFoot(shown: number, count: number): string {
  return shown < count ? `The ${shown} largest of ${count}. Choose a bar to read it.` : 'Choose a bar to read it.'
}

/**
 * Returns the name a row shows, since the server sends an empty one for entries without a name.
 */
export function rowName(name: string): string {
  return name.trim() || 'No name'
}

/**
 * Returns the table as the rows of a file: the name and the amount as booked, under a header line. Amounts are
 * bare numbers, which every spreadsheet reads whatever the account's currency is.
 */
export function tableCsv(table: ReportTable): CsvCell[][] {
  return [[FACTS[table.kind].nameTitle, 'Amount'], ...table.rows.map((row) => [rowName(row.name), row.amount])]
}

/**
 * Returns the name of the exported file, which says which report it is and for which days.
 */
export function csvFileName(kind: ReportKind, range: DayRange): string {
  return `${FACTS[kind].fileName}-${range.start}-to-${range.end}.csv`
}
