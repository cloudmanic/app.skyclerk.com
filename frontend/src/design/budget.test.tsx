//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BudgetBar, type BudgetBarProps } from './budget'

const LABEL = 'Budget of Website refresh'

/** Draws a bar and returns what there is to see of it. */
function draw(props: Partial<BudgetBarProps>) {
  const { container } = render(<BudgetBar spent={0} budget={1000} text="some left" label={LABEL} {...props} />)
  const swipes = [...container.querySelectorAll<HTMLElement>('[style*="clip-path"]')].map(({ style }) => ({ color: style.backgroundColor, width: style.width, left: style.left }))
  const line = container.querySelector<HTMLElement>('[data-testid="budget-line"]')?.style.left ?? null
  return { swipes, line }
}

describe('BudgetBar', () => {
  it('is green under the warning', () => {
    expect(draw({ spent: 450 })).toEqual({ swipes: [{ color: 'var(--leaf)', width: 'max(12px, 45%)', left: '' }], line: null })
    expect(screen.getByText('45%')).toHaveClass('text-ink')
    expect(screen.getByText('some left')).toHaveClass('text-ink2')
  })

  it.each([
    [799, undefined, 'var(--leaf)'],
    [800, undefined, 'var(--sun)'],
    [1000, undefined, 'var(--sun)'],
    [800, 90, 'var(--leaf)'],
    [900, 90, 'var(--sun)'],
  ])('with %i of 1000 used and a warning at %s is %s', (spent, warnAt, color) => {
    expect(draw({ spent, warnAt }).swipes.map((swipe) => swipe.color)).toEqual([color])
  })

  it('stays in its box over the budget, with a line where the budget ended and red after it', () => {
    const { swipes, line } = draw({ spent: 1250, text: '10:00 over' })
    const end = 'clamp(12px, 80%, 100% - 12px)'
    expect(swipes).toEqual([
      { color: 'var(--leaf)', width: end, left: '' },
      { color: 'var(--blush)', width: '', left: end },
    ])
    expect(line).toBe(end)
    expect(screen.getByText('125%')).toHaveClass('text-out')
    expect(screen.getByText('10:00 over')).toHaveClass('text-out')
  })

  it('puts the numbers beside the bar only when its own column has room for both', () => {
    draw({ spent: 450 })
    expect(screen.getByRole('meter')).toHaveClass('flex-wrap', 'md:@min-[300px]:flex-nowrap')
    expect(screen.getByRole('meter').parentElement).toHaveClass('@container')
  })

  it('draws only the thin line when nothing is used', () => {
    expect(draw({ spent: 0 })).toEqual({ swipes: [], line: null })
    expect(screen.getByText('0%')).toHaveClass('text-ink')
  })

  it.each([
    [996, '99%'],
    [999.9, '99%'],
    [1000, '100%'],
    [1000.1, '101%'],
    [1002, '101%'],
    [1014, '101%'],
    [1016, '102%'],
    [290, '29%'],
    [1, '0%'],
  ])('writes %d of 1000 as %s', (spent, percent) => {
    draw({ spent })
    expect(screen.getByText(percent)).toBeInTheDocument()
  })

  it('is over at once when the budget is nothing', () => {
    expect(draw({ spent: 1, budget: 0, text: '0:01 over' })).toEqual({ swipes: [{ color: 'var(--blush)', width: '', left: '' }], line: null })
    expect(screen.getByText('Over')).toHaveClass('text-out')
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuetext', 'Over, 0:01 over')
  })

  it('is not over when the budget is nothing and nothing is used', () => {
    expect(draw({ spent: 0, budget: 0 })).toEqual({ swipes: [], line: null })
    expect(screen.getByText('0%')).toHaveClass('text-ink')
  })

  it('shows only the text without a budget', () => {
    expect(draw({ spent: 500, budget: null, text: 'No budget' })).toEqual({ swipes: [], line: null })
    expect(screen.getByText('No budget')).toBeInTheDocument()
    expect(screen.queryByRole('meter')).toBeNull()
    expect(screen.queryByText(/%/)).toBeNull()
  })

  it('says all of it to a screen reader', () => {
    draw({ spent: 1250, text: '10:00 over' })
    const meter = screen.getByRole('meter', { name: LABEL })
    expect(meter).toHaveAttribute('aria-valuetext', '125%, 10:00 over')
    expect(meter).toHaveAttribute('aria-valuemin', '0')
    expect(meter).toHaveAttribute('aria-valuemax', '1000')
    // A value above the maximum is not valid, so the number stops there.
    expect(meter).toHaveAttribute('aria-valuenow', '1000')
  })

  it('gives the used part as the value', () => {
    draw({ spent: 450, text: '22:00 left' })
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '450')
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuetext', '45%, 22:00 left')
  })
})
