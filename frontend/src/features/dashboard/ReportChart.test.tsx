//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { ReportChart } from './ReportChart'
import { buildTable } from './reportTable'

const BY_CATEGORY = buildTable('category', [
  { name: 'Rent', amount: -2400 },
  { name: 'Sales', amount: 9000 },
  { name: 'Software', amount: -600 },
  { name: 'Consulting', amount: 3000 },
])

/** Returns what the heading of the chart reads out: a name and an amount. */
function readout(): string {
  return screen.getByTestId('report-chart').querySelector('[aria-live]')?.textContent ?? ''
}

/** Returns the swipe drawn behind a bar's name. */
function swipeOf(bar: HTMLElement): HTMLElement {
  return bar.firstElementChild as HTMLElement
}

describe('ReportChart', () => {
  it('draws a bar for every row, gains first, each named with its amount', () => {
    renderScreen(<ReportChart table={BY_CATEGORY} />)
    expect(screen.getAllByTestId('report-bar').map((bar) => bar.getAttribute('aria-label'))).toEqual(['Sales: $9,000.00', 'Consulting: $3,000.00', 'Rent: −$2,400.00', 'Software: −$600.00'])
  })

  it('reads the total out until a bar is chosen', () => {
    renderScreen(<ReportChart table={BY_CATEGORY} />)
    expect(screen.getByTestId('report-chart-name')).toHaveTextContent('Profit')
    expect(readout()).toContain('$9,000.00')
  })

  it('reads a chosen bar out, and the total again when it is let go', async () => {
    const { user } = renderScreen(<ReportChart table={BY_CATEGORY} />)
    const rent = screen.getByRole('button', { name: 'Rent: −$2,400.00' })
    await user.click(rent)
    expect(rent).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('report-chart-name')).toHaveTextContent('Rent')
    expect(readout()).toContain('−$2,400.00')

    await user.click(rent)
    expect(rent).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('report-chart-name')).toHaveTextContent('Profit')
  })

  it('moves from one bar to another', async () => {
    const { user } = renderScreen(<ReportChart table={BY_CATEGORY} />)
    await user.click(screen.getByRole('button', { name: 'Rent: −$2,400.00' }))
    await user.click(screen.getByRole('button', { name: 'Sales: $9,000.00' }))
    expect(screen.getByTestId('report-chart-name')).toHaveTextContent('Sales')
    expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1)
  })

  it('names the two kinds of money when both appear', () => {
    renderScreen(<ReportChart table={BY_CATEGORY} />)
    expect(screen.getByText('came in')).toBeInTheDocument()
    expect(screen.getByText('went out')).toBeInTheDocument()
  })

  it('leaves the words out when there is only one kind of money', () => {
    renderScreen(<ReportChart table={buildTable('expense', [{ name: 'Home Depot', amount: -84.12 }, { name: 'Landlord', amount: -2400 }])} />)
    expect(screen.queryByText('came in')).toBeNull()
    expect(screen.queryByText('went out')).toBeNull()
    expect(screen.getByTestId('report-chart-name')).toHaveTextContent('Total expenses')
    expect(readout()).toContain('−$2,484.12')
  })

  it('makes each swipe as long as its share of the largest, and never too short to see', () => {
    renderScreen(<ReportChart table={BY_CATEGORY} />)
    const [sales, consulting, , software] = screen.getAllByTestId('report-bar')
    expect(swipeOf(sales).style.width).toBe('max(26px, 100%)')
    expect(swipeOf(consulting).style.width).toBe('max(26px, 33.33%)')
    expect(swipeOf(software).style.width).toBe('max(26px, 6.67%)')
  })

  it('draws money in on green and money out on red', () => {
    renderScreen(<ReportChart table={BY_CATEGORY} />)
    const [sales, , rent] = screen.getAllByTestId('report-bar')
    expect(swipeOf(sales).outerHTML).toContain('var(--leaf)')
    expect(swipeOf(rent).outerHTML).toContain('var(--blush)')
  })

  it('reads the largest label out, since labels have no total', () => {
    renderScreen(<ReportChart table={buildTable('label', [{ name: 'Shop', amount: -500 }, { name: 'Online', amount: 1200 }])} />)
    expect(screen.getByTestId('report-chart-name')).toHaveTextContent('Online')
    expect(readout()).toContain('$1,200.00')
  })

  it('gives a row without a name one', () => {
    renderScreen(<ReportChart table={buildTable('income', [{ name: '', amount: 10 }])} />)
    expect(screen.getByRole('button', { name: 'No name: $10.00' })).toBeInTheDocument()
  })

  it('draws only the largest of a long report and says so', () => {
    const rows = Array.from({ length: 40 }, (_, index) => ({ name: `Customer ${index + 1}`, amount: 100 + index }))
    renderScreen(<ReportChart table={buildTable('income', rows)} />)
    expect(screen.getAllByTestId('report-bar')).toHaveLength(16)
    expect(screen.getByText('The 16 largest of 40. Choose a bar to read it.')).toBeInTheDocument()
  })

  it('says how to read a short report', () => {
    renderScreen(<ReportChart table={BY_CATEGORY} />)
    expect(screen.getByText('Choose a bar to read it.')).toBeInTheDocument()
  })

  it('writes money the way the business does', () => {
    renderScreen(<ReportChart table={BY_CATEGORY} />, { money: { currency: 'JPY', locale: 'ja-JP' } })
    expect(screen.getAllByTestId('report-bar')[0].getAttribute('aria-label')).toMatch(/^Sales: [¥￥]9,000$/)
  })
})
