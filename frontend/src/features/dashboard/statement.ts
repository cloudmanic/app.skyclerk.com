//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { Category, CategoryKind, NameAmount } from '../../api/types'
import type { CsvCell } from '../../lib/csv'
import { roundCents } from './periods'
import type { DayRange } from './ranges'

/** Income and expenses by category for a range of days, with their totals and the profit. */
export interface Statement {
  /** Categories that brought money in, by name. */
  income: NameAmount[]
  /** Categories that cost money, by name, as amounts above zero. A line below zero is a net refund. */
  expenses: NameAmount[]
  totalIncome: number
  totalExpenses: number
  /** Below zero for a loss. */
  profit: number
  /** True when nothing was booked in the range. */
  isEmpty: boolean
}

/**
 * Orders two lines by name without regard to capitals, as a printed statement does.
 */
function byName(a: NameAmount, b: NameAmount): number {
  return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.name.localeCompare(b.name)
}

/**
 * Returns the kind of each category name, for the names that have exactly one. Two categories can share a
 * name across income and expense, and the report adds those together, so such a name has no kind of its own.
 */
export function kindsByName(categories: Array<Pick<Category, 'name' | 'type'>>): Map<string, CategoryKind> {
  const kinds = new Map<string, CategoryKind | null>()
  for (const category of categories) {
    const seen = kinds.get(category.name)
    kinds.set(category.name, seen === undefined || seen === category.type ? category.type : null)
  }
  const known = new Map<string, CategoryKind>()
  for (const [name, kind] of kinds) if (kind) known.set(name, kind)
  return known
}

/**
 * Splits the profit and loss by category into its two halves and totals them the way the PDF does, so the
 * screen and the file show the same figures: every line is rounded to cents and the totals add the rounded
 * lines. A category's kind decides its half, so a refund lowers its own category; without a known kind the
 * sign of the amount decides.
 */
export function buildStatement(rows: NameAmount[], kinds: Map<string, CategoryKind> = new Map()): Statement {
  const income: NameAmount[] = []
  const expenses: NameAmount[] = []
  for (const row of rows) {
    const amount = roundCents(row.amount)
    const kind = kinds.get(row.name) ?? (amount > 0 ? 'income' : 'expense')
    if (kind === 'income') income.push({ name: row.name, amount })
    else expenses.push({ name: row.name, amount: roundCents(-amount) })
  }
  income.sort(byName)
  expenses.sort(byName)
  const totalIncome = roundCents(income.reduce((sum, row) => sum + row.amount, 0))
  const totalExpenses = roundCents(expenses.reduce((sum, row) => sum + row.amount, 0))
  return { income, expenses, totalIncome, totalExpenses, profit: roundCents(totalIncome - totalExpenses), isEmpty: rows.length === 0 }
}

/**
 * Returns the name a line shows, since the server can send a category without one.
 */
export function lineName(name: string): string {
  return name.trim() || 'No name'
}

/**
 * Returns the statement as the rows of a file: one line per category, then the totals, each with its section
 * in front. Amounts are bare numbers, which every spreadsheet reads whatever the account's currency is.
 */
export function statementCsv(statement: Statement): CsvCell[][] {
  return [
    ['Section', 'Category', 'Amount'],
    ...statement.income.map((row) => ['Income', lineName(row.name), row.amount]),
    ['Income', 'Total income', statement.totalIncome],
    ...statement.expenses.map((row) => ['Expenses', lineName(row.name), row.amount]),
    ['Expenses', 'Total expenses', statement.totalExpenses],
    ['Profit', '', statement.profit],
  ]
}

/**
 * Returns the name of the spreadsheet file for some days.
 */
export function csvName(range: DayRange): string {
  return `skyclerk-income-statement-${range.start}-to-${range.end}.csv`
}
