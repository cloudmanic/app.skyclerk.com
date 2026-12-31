//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { buildStatement } from './statement'
import { PrintedStatement, StatementPaper } from './StatementPaper'

const RANGE = { start: '2026-01-01', end: '2026-12-29' }

const STATEMENT = buildStatement([
  { name: 'Sales', amount: 9000 },
  { name: 'Consulting', amount: 3851.6 },
  { name: 'Rent', amount: -2400 },
  { name: 'Software', amount: -1243.7 },
])

/** Returns the lines of one half as "name amount". */
function linesOf(half: 'income' | 'expenses'): string[] {
  return within(screen.getByTestId(`statement-${half}`))
    .getAllByTestId('statement-line')
    .map((line) => line.textContent ?? '')
}

describe('StatementPaper', () => {
  it('says whose statement it is and for which days', () => {
    renderScreen(<StatementPaper statement={STATEMENT} range={RANGE} businessName="Hilltop Bakery" />)
    expect(screen.getByRole('heading', { name: 'Hilltop Bakery' })).toBeInTheDocument()
    expect(screen.getByText('Jan 1, 2026 – Dec 29, 2026')).toBeInTheDocument()
  })

  it('lists each half by name with its total', () => {
    renderScreen(<StatementPaper statement={STATEMENT} range={RANGE} businessName="Hilltop Bakery" />)
    expect(linesOf('income')).toEqual(['Consulting$3,851.60', 'Sales$9,000.00'])
    expect(linesOf('expenses')).toEqual(['Rent$2,400.00', 'Software$1,243.70'])
    expect(within(screen.getByTestId('statement-income')).getByTestId('statement-total')).toHaveTextContent('Total income$12,851.60')
    expect(within(screen.getByTestId('statement-expenses')).getByTestId('statement-total')).toHaveTextContent('Total expenses$3,643.70')
  })

  it('colours each half: money in green, money out red', () => {
    renderScreen(<StatementPaper statement={STATEMENT} range={RANGE} businessName="Hilltop Bakery" />)
    expect(screen.getByText('$9,000.00')).toHaveClass('text-in')
    expect(screen.getByText('$2,400.00')).toHaveClass('text-out')
  })

  it('ends with the profit', () => {
    renderScreen(<StatementPaper statement={STATEMENT} range={RANGE} businessName="Hilltop Bakery" />)
    expect(screen.getByTestId('statement-profit')).toHaveTextContent('Profit$9,207.90')
    expect(screen.getByText('$9,207.90')).toHaveClass('text-in')
  })

  it('calls a result below zero a loss', () => {
    renderScreen(<StatementPaper statement={buildStatement([{ name: 'Sales', amount: 100 }, { name: 'Rent', amount: -2400 }])} range={RANGE} businessName="Hilltop Bakery" />)
    expect(screen.getByTestId('statement-profit')).toHaveTextContent('Loss−$2,300.00')
    expect(screen.getByText('−$2,300.00')).toHaveClass('text-out')
  })

  it('says "None" for a half with no lines, and still totals it', () => {
    renderScreen(<StatementPaper statement={buildStatement([{ name: 'Rent', amount: -2400 }])} range={RANGE} businessName="Hilltop Bakery" />)
    const income = within(screen.getByTestId('statement-income'))
    expect(income.getByText('None')).toBeInTheDocument()
    expect(income.queryByTestId('statement-line')).toBeNull()
    expect(income.getByTestId('statement-total')).toHaveTextContent('Total income$0.00')
  })

  it('shows a refund in an expense category as a line below zero', () => {
    const kinds = new Map([['Supplies', 'expense' as const]])
    renderScreen(<StatementPaper statement={buildStatement([{ name: 'Supplies', amount: 20 }], kinds)} range={RANGE} businessName="Hilltop Bakery" />)
    expect(linesOf('expenses')).toEqual(['Supplies−$20.00'])
  })

  it('gives a category without a name one', () => {
    renderScreen(<StatementPaper statement={buildStatement([{ name: '', amount: 5 }])} range={RANGE} businessName="Hilltop Bakery" />)
    expect(linesOf('income')).toEqual(['No name$5.00'])
  })

  it('names the document when it stands alone', () => {
    renderScreen(<StatementPaper statement={STATEMENT} range={RANGE} businessName="Hilltop Bakery" titled />)
    expect(screen.getByText('Income Statement, Jan 1, 2026 – Dec 29, 2026')).toBeInTheDocument()
  })

  it('writes money the way the business does', () => {
    renderScreen(<StatementPaper statement={STATEMENT} range={RANGE} businessName="Hilltop Bakery" />, { money: { currency: 'EUR', locale: 'de-DE' } })
    expect(screen.getByTestId('statement-profit')).toHaveTextContent(/9\.207,90\s€/)
  })
})

describe('PrintedStatement', () => {
  it('draws the statement outside the app, for paper only', () => {
    const { container } = renderScreen(<PrintedStatement statement={STATEMENT} range={RANGE} businessName="Hilltop Bakery" />)
    const sheet = screen.getByTestId('statement-print-sheet')
    expect(container).not.toContainElement(sheet)
    expect(sheet.parentElement).toBe(document.body)
    expect(sheet).toHaveAttribute('data-print-sheet')
    expect(sheet).toHaveClass('hidden', 'print:block')
  })

  it('prints as ink on white whatever the screen’s mode', () => {
    renderScreen(<PrintedStatement statement={STATEMENT} range={RANGE} businessName="Hilltop Bakery" />)
    expect(screen.getByTestId('statement-print-sheet')).toHaveClass('scheme-light')
  })

  it('carries the whole statement under its own title', () => {
    renderScreen(<PrintedStatement statement={STATEMENT} range={RANGE} businessName="Hilltop Bakery" />)
    const sheet = within(screen.getByTestId('statement-print-sheet'))
    expect(sheet.getByText('Hilltop Bakery')).toBeInTheDocument()
    expect(sheet.getByText('Income Statement, Jan 1, 2026 – Dec 29, 2026')).toBeInTheDocument()
    expect(sheet.getByTestId('statement-profit')).toHaveTextContent('Profit$9,207.90')
    expect(sheet.queryByRole('button')).toBeNull()
  })

  it('leaves the page when the statement does', () => {
    const { unmount } = renderScreen(<PrintedStatement statement={STATEMENT} range={RANGE} businessName="Hilltop Bakery" />)
    unmount()
    expect(document.querySelector('[data-print-sheet]')).toBeNull()
  })
})
