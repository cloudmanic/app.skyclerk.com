//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { MonthStory } from './MonthStory'
import { monthKey, type MonthTotals } from './periods'

/**
 * Builds the thirteen months that end with December 2026 from what was left in each, oldest first. Each month
 * took in 1,000 more than its profit and spent 1,000, so every figure of a readout can be told apart.
 */
function trend(...profits: number[]): MonthTotals[] {
  return profits.map((profit, index) => {
    const key = monthKey(2025, 11 + index)
    return { key, year: Number(key.slice(0, 4)), month: Number(key.slice(5)), income: profit + 1000, expense: 1000, profit }
  })
}

/** Returns the bar that is circled. */
function circled(): HTMLElement {
  return screen.getAllByRole('button').find((button) => button.getAttribute('aria-pressed') === 'true') as HTMLElement
}

const YEAR = trend(50, -300, -100, 40, -60, 120, 180, -30, 200, 260, 280, 500, 1157.37)

describe('MonthStory', () => {
  it('draws the last twelve months as bars, each named with what was left', () => {
    renderScreen(<MonthStory months={YEAR} />)
    const bars = screen.getAllByRole('button')
    expect(bars).toHaveLength(12)
    expect(bars[0]).toHaveAccessibleName('January 2026: −$300.00')
    expect(bars[11]).toHaveAccessibleName('December 2026: $1,157.37')
  })

  it('circles the best month, says so in pen, and reads it out', () => {
    renderScreen(<MonthStory months={YEAR} />)
    expect(circled()).toHaveAccessibleName('December 2026: $1,157.37')
    expect(screen.getByText('best month')).toBeInTheDocument()
    const readout = within(screen.getByTestId('month-readout'))
    expect(readout.getByTestId('month-name')).toHaveTextContent('December 2026')
    expect(readout.getByText('$2,157.37')).toHaveClass('text-in')
    expect(readout.getByText('$1,000.00')).toHaveClass('text-out')
    expect(readout.getByText('$1,157.37')).toBeInTheDocument()
    expect(readout.getByText('made')).toBeInTheDocument()
  })

  it('reads out the month that is chosen: what came in, what went out and what was lost', async () => {
    const { user } = renderScreen(<MonthStory months={YEAR} />)
    await user.click(screen.getByRole('button', { name: 'January 2026: −$300.00' }))
    expect(circled()).toHaveAccessibleName('January 2026: −$300.00')
    expect(screen.queryByText('best month')).toBeNull()
    const readout = within(screen.getByTestId('month-readout'))
    expect(readout.getByTestId('month-name')).toHaveTextContent('January 2026')
    expect(readout.getByText('$700.00')).toBeInTheDocument()
    expect(readout.getByText('$1,000.00')).toBeInTheDocument()
    expect(readout.getByText('−$300.00')).toHaveClass('text-out')
    expect(readout.getByText('lost')).toBeInTheDocument()
  })

  it('says "best month" again when the best month is chosen again', async () => {
    const { user } = renderScreen(<MonthStory months={YEAR} />)
    await user.click(screen.getByRole('button', { name: 'June 2026: $180.00' }))
    expect(screen.queryByText('best month')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'December 2026: $1,157.37' }))
    expect(screen.getByText('best month')).toBeInTheDocument()
  })

  it('circles the latest month when no month gained', () => {
    renderScreen(<MonthStory months={trend(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1800, -1700, -1451.03)} />)
    expect(circled()).toHaveAccessibleName('December 2026: −$1,451.03')
    expect(screen.queryByText('best month')).toBeNull()
    expect(within(screen.getByTestId('month-readout')).getByText('lost')).toBeInTheDocument()
  })

  it('draws what was left over all thirteen months as one line', () => {
    renderScreen(<MonthStory months={YEAR} />)
    const figure = within(screen.getByTestId('profit-trend'))
    expect(figure.getByText('Profit, Dec 2025 to Dec 2026')).toBeInTheDocument()
    expect(figure.getByRole('img')).toHaveAccessibleName('Profit by month over 13 months: 50, -300, -100, 40, -60, 120, 180, -30, 200, 260, 280, 500, 1157')
  })

  it('leads to the reports', () => {
    renderScreen(<MonthStory months={YEAR} />)
    expect(screen.getByTestId('open-reports')).toHaveAttribute('href', '/reports')
    expect(screen.getByRole('heading', { name: 'Month by month' })).toBeInTheDocument()
  })

  it('writes money the way the business does', () => {
    renderScreen(<MonthStory months={YEAR} />, { money: { currency: 'GBP', locale: 'en-GB' } })
    expect(circled()).toHaveAccessibleName('December 2026: £1,157.37')
  })

  it('draws one month without a trend, and nothing to read out for no months', () => {
    const one = renderScreen(<MonthStory months={trend(25)} />)
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(screen.queryByTestId('profit-trend')).toBeNull()
    one.unmount()
    renderScreen(<MonthStory months={[]} />)
    expect(screen.queryByTestId('month-readout')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
