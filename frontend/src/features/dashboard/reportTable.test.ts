//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { toCsv } from '../../lib/csv'
import { BAR_LIMIT, buildBars, buildTable, chartFoot, csvFileName, parseKind, REPORT_KINDS, reportFacts, rowName, tableCsv } from './reportTable'

const ROWS = [
  { name: 'Advertising', amount: -320 },
  { name: 'Consulting', amount: 4651.1 },
  { name: 'Contract Labor', amount: -4800 },
  { name: 'Other Income', amount: 125 },
  { name: 'Sales', amount: 8075.5 },
]

describe('the four reports', () => {
  it('lists them in the order of the picker', () => {
    expect(REPORT_KINDS.map((kind) => reportFacts(kind).title)).toEqual(['Income by Contact', 'Expense by Contact', 'Profit & Loss by Label', 'Profit & Loss by Category'])
  })

  it('names the rows and the sum of each', () => {
    expect(REPORT_KINDS.map((kind) => reportFacts(kind).nameTitle)).toEqual(['Contact', 'Contact', 'Label', 'Category'])
    expect(REPORT_KINDS.map((kind) => reportFacts(kind).totalTitle)).toEqual(['Total income', 'Total expenses', null, 'Profit'])
  })

  it('asks a question in the hero', () => {
    expect(reportFacts('category').headline).toBe('Where the money went.')
    expect(reportFacts('label').headline).toBe('Where the money went.')
    expect(reportFacts('income').headline).toBe('Who paid you.')
    expect(reportFacts('expense').headline).toBe('Who you paid.')
  })

  it('reads the report from the address and opens on categories', () => {
    expect(parseKind('label')).toBe('label')
    expect(parseKind('income')).toBe('income')
    expect(parseKind('expense')).toBe('expense')
    expect(parseKind('category')).toBe('category')
    expect(parseKind('nonsense')).toBe('category')
    expect(parseKind(null)).toBe('category')
  })
})

describe('buildTable', () => {
  it('puts money in first, largest first, then money out, largest first', () => {
    expect(buildTable('category', ROWS).rows.map((row) => row.name)).toEqual(['Sales', 'Consulting', 'Other Income', 'Contract Labor', 'Advertising'])
  })

  it('adds the rows up', () => {
    expect(buildTable('category', ROWS).total).toBe(7731.6)
    expect(buildTable('income', [{ name: 'Acme', amount: 5400 }, { name: 'Bolt', amount: 0.1 }, { name: 'Core', amount: 0.2 }]).total).toBe(5400.3)
    expect(buildTable('expense', [{ name: 'Depot', amount: -640.11 }, { name: 'Cafe', amount: -14.75 }]).total).toBe(-654.86)
  })

  it('has no sum for labels, where one entry counts under each of its labels', () => {
    expect(buildTable('label', [{ name: 'Shop', amount: -812.4 }]).total).toBeNull()
  })

  it('orders equal amounts by name', () => {
    expect(buildTable('income', [{ name: 'Zed', amount: 5 }, { name: 'Abe', amount: 5 }]).rows.map((row) => row.name)).toEqual(['Abe', 'Zed'])
    expect(buildTable('expense', [{ name: 'Zed', amount: -5 }, { name: 'Abe', amount: -5 }]).rows.map((row) => row.name)).toEqual(['Abe', 'Zed'])
  })

  it('rounds the unrounded sums the server sends, and totals what it shows', () => {
    const table = buildTable('category', [{ name: 'A', amount: 1200.1000000000001 }, { name: 'B', amount: -0.30000000000000004 }])
    expect(table.rows).toEqual([{ name: 'A', amount: 1200.1 }, { name: 'B', amount: -0.3 }])
    expect(table.total).toBe(1199.8)
  })

  it('counts a row of nothing as money in', () => {
    expect(buildTable('category', [{ name: 'Wash', amount: 0 }, { name: 'Rent', amount: -1 }]).rows.map((row) => row.name)).toEqual(['Wash', 'Rent'])
  })

  it('is empty with a sum of zero when the server sent nothing', () => {
    expect(buildTable('category', [])).toEqual({ kind: 'category', rows: [], total: 0 })
  })

  it('does not change the rows it was given', () => {
    const rows = [{ name: 'B', amount: 1 }, { name: 'A', amount: 2 }]
    buildTable('income', rows)
    expect(rows.map((row) => row.name)).toEqual(['B', 'A'])
  })
})

describe('buildBars', () => {
  it('makes each bar as long as its share of the largest', () => {
    const bars = buildBars(buildTable('category', ROWS))
    expect(bars.map((bar) => bar.name)).toEqual(['Sales', 'Consulting', 'Other Income', 'Contract Labor', 'Advertising'])
    expect(bars[0].share).toBe(1)
    expect(bars[3].share).toBeCloseTo(4800 / 8075.5)
    expect(bars[3].amount).toBe(-4800)
  })

  it('keeps the largest when there are too many to read, in the order of the table', () => {
    const rows = Array.from({ length: 20 }, (_, index) => ({ name: `Income ${index}`, amount: index + 1 })).concat([{ name: 'Big bill', amount: -500 }, { name: 'Small bill', amount: -0.5 }])
    const table = buildTable('category', rows)
    const bars = buildBars(table)
    expect(bars).toHaveLength(BAR_LIMIT)
    expect(bars.map((bar) => bar.name)).toContain('Big bill')
    expect(bars.map((bar) => bar.name)).not.toContain('Small bill')
    expect(bars.map((bar) => bar.name)).not.toContain('Income 0')
    expect(bars[bars.length - 1].name).toBe('Big bill')
    expect(bars[bars.length - 1].share).toBe(1)
  })

  it('takes a limit', () => {
    expect(buildBars(buildTable('category', ROWS), 2).map((bar) => bar.name)).toEqual(['Sales', 'Contract Labor'])
  })

  it('gives bars of no length when every row is nothing', () => {
    expect(buildBars(buildTable('category', [{ name: 'Wash', amount: 0 }]))).toEqual([{ name: 'Wash', amount: 0, share: 0 }])
  })

  it('has no bars without rows', () => {
    expect(buildBars(buildTable('label', []))).toEqual([])
  })
})

describe('the words around the chart', () => {
  it('says how to read it, and when rows are left out', () => {
    expect(chartFoot(5, 5)).toBe('Choose a bar to read it.')
    expect(chartFoot(16, 40)).toBe('The 16 largest of 40. Choose a bar to read it.')
  })

  it('names a row that has no name', () => {
    expect(rowName('')).toBe('No name')
    expect(rowName(' ')).toBe('No name')
    expect(rowName('Acme')).toBe('Acme')
  })
})

describe('the file', () => {
  it('has the name and the amount as booked under a header', () => {
    expect(tableCsv(buildTable('category', ROWS))).toEqual([
      ['Category', 'Amount'],
      ['Sales', 8075.5],
      ['Consulting', 4651.1],
      ['Other Income', 125],
      ['Contract Labor', -4800],
      ['Advertising', -320],
    ])
  })

  it('heads the first column after what the rows are', () => {
    expect(tableCsv(buildTable('label', []))).toEqual([['Label', 'Amount']])
    expect(tableCsv(buildTable('income', []))[0]).toEqual(['Contact', 'Amount'])
    expect(tableCsv(buildTable('expense', []))[0]).toEqual(['Contact', 'Amount'])
  })

  it('keeps amounts as numbers and quotes names that need it', () => {
    const rows = tableCsv(buildTable('expense', [{ name: 'Smith, Jones & Co', amount: -1234.5 }, { name: '', amount: -2 }]))
    expect(toCsv(rows)).toBe('Contact,Amount\r\n"Smith, Jones & Co",-1234.5\r\nNo name,-2')
  })

  it('is named after the report and the days', () => {
    const range = { start: '2026-01-01', end: '2026-12-29' }
    expect(csvFileName('category', range)).toBe('skyclerk-profit-and-loss-by-category-2026-01-01-to-2026-12-29.csv')
    expect(csvFileName('label', range)).toBe('skyclerk-profit-and-loss-by-label-2026-01-01-to-2026-12-29.csv')
    expect(csvFileName('income', range)).toBe('skyclerk-income-by-contact-2026-01-01-to-2026-12-29.csv')
    expect(csvFileName('expense', range)).toBe('skyclerk-expense-by-contact-2026-01-01-to-2026-12-29.csv')
  })
})
