//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import type { CategoryKind } from '../../api/types'
import { toCsv } from '../../lib/csv'
import { buildStatement, csvName, kindsByName, lineName, statementCsv } from './statement'

const ROWS = [
  { name: 'Sales', amount: 8075.5 },
  { name: 'Rent', amount: -2400 },
  { name: 'consulting', amount: 4651.1 },
  { name: 'Advertising', amount: -320 },
  { name: 'Other Income', amount: 125 },
]

describe('buildStatement', () => {
  it('splits the categories into what came in and what went out, by name', () => {
    const statement = buildStatement(ROWS)
    expect(statement.income).toEqual([
      { name: 'consulting', amount: 4651.1 },
      { name: 'Other Income', amount: 125 },
      { name: 'Sales', amount: 8075.5 },
    ])
    expect(statement.expenses).toEqual([
      { name: 'Advertising', amount: 320 },
      { name: 'Rent', amount: 2400 },
    ])
  })

  it('totals each half and the profit', () => {
    const statement = buildStatement(ROWS)
    expect(statement.totalIncome).toBe(12851.6)
    expect(statement.totalExpenses).toBe(2720)
    expect(statement.profit).toBe(10131.6)
    expect(statement.isEmpty).toBe(false)
  })

  it('shows a loss as a profit below zero', () => {
    const statement = buildStatement([{ name: 'Sales', amount: 100 }, { name: 'Rent', amount: -350.25 }])
    expect(statement.profit).toBe(-250.25)
  })

  it('is empty, with zeros, when nothing was booked', () => {
    expect(buildStatement([])).toEqual({ income: [], expenses: [], totalIncome: 0, totalExpenses: 0, profit: 0, isEmpty: true })
  })

  it('rounds every line to cents and adds up the rounded lines, as the PDF does', () => {
    const statement = buildStatement([
      { name: 'A', amount: 0.014 },
      { name: 'B', amount: 0.014 },
      { name: 'C', amount: 1200.1000000000001 },
      { name: 'D', amount: -0.30000000000000004 },
    ])
    expect(statement.income.map((row) => row.amount)).toEqual([0.01, 0.01, 1200.1])
    expect(statement.totalIncome).toBe(1200.12)
    expect(statement.totalExpenses).toBe(0.3)
    expect(statement.profit).toBe(1199.82)
  })

  it('files a category that nets to nothing under expenses when its kind is not known', () => {
    const statement = buildStatement([{ name: 'Wash', amount: 0 }])
    expect(statement.income).toEqual([])
    expect(statement.expenses).toEqual([{ name: 'Wash', amount: 0 }])
    expect(Object.is(statement.expenses[0].amount, 0)).toBe(true)
    expect(statement.isEmpty).toBe(false)
  })

  it('lets a category’s kind decide its half, so a refund lowers its own category', () => {
    const kinds = new Map<string, CategoryKind>([
      ['Supplies', 'expense'],
      ['Sales', 'income'],
    ])
    const statement = buildStatement([{ name: 'Supplies', amount: 20 }, { name: 'Sales', amount: -5 }, { name: 'Rent', amount: -100 }], kinds)
    expect(statement.income).toEqual([{ name: 'Sales', amount: -5 }])
    expect(statement.expenses).toEqual([
      { name: 'Rent', amount: 100 },
      { name: 'Supplies', amount: -20 },
    ])
    expect(statement.totalIncome).toBe(-5)
    expect(statement.totalExpenses).toBe(80)
    expect(statement.profit).toBe(-85)
  })

  it('keeps the same profit whichever way the halves are decided', () => {
    const rows = [{ name: 'Supplies', amount: 20 }, { name: 'Sales', amount: 300 }, { name: 'Rent', amount: -100 }]
    expect(buildStatement(rows, new Map([['Supplies', 'expense']])).profit).toBe(buildStatement(rows).profit)
  })
})

describe('kindsByName', () => {
  it('maps each name to its kind', () => {
    const kinds = kindsByName([{ name: 'Sales', type: 'income' }, { name: 'Rent', type: 'expense' }])
    expect([...kinds]).toEqual([['Sales', 'income'], ['Rent', 'expense']])
  })

  it('leaves out a name that is both income and expense', () => {
    const kinds = kindsByName([{ name: 'Misc', type: 'income' }, { name: 'Misc', type: 'expense' }, { name: 'Rent', type: 'expense' }, { name: 'Rent', type: 'expense' }])
    expect([...kinds]).toEqual([['Rent', 'expense']])
  })

  it('is empty without categories', () => {
    expect(kindsByName([]).size).toBe(0)
  })
})

describe('the files', () => {
  it('names a line that has no name', () => {
    expect(lineName('')).toBe('No name')
    expect(lineName('  ')).toBe('No name')
    expect(lineName('Rent')).toBe('Rent')
  })

  it('writes the statement as rows with a section in front', () => {
    expect(statementCsv(buildStatement(ROWS))).toEqual([
      ['Section', 'Category', 'Amount'],
      ['Income', 'consulting', 4651.1],
      ['Income', 'Other Income', 125],
      ['Income', 'Sales', 8075.5],
      ['Income', 'Total income', 12851.6],
      ['Expenses', 'Advertising', 320],
      ['Expenses', 'Rent', 2400],
      ['Expenses', 'Total expenses', 2720],
      ['Profit', '', 10131.6],
    ])
  })

  it('writes a loss as a number below zero that a spreadsheet reads as a number', () => {
    const rows = statementCsv(buildStatement([{ name: 'Rent, office', amount: -50 }]))
    expect(toCsv(rows)).toBe('Section,Category,Amount\r\nIncome,Total income,0\r\nExpenses,"Rent, office",50\r\nExpenses,Total expenses,50\r\nProfit,,-50')
  })

  it('still has its totals when nothing was booked', () => {
    expect(statementCsv(buildStatement([]))).toEqual([
      ['Section', 'Category', 'Amount'],
      ['Income', 'Total income', 0],
      ['Expenses', 'Total expenses', 0],
      ['Profit', '', 0],
    ])
  })

  it('names the file after the days', () => {
    const range = { start: '2026-01-01', end: '2026-12-29' }
    expect(csvName(range)).toBe('skyclerk-income-statement-2026-01-01-to-2026-12-29.csv')
  })
})
