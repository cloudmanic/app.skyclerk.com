//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { MoneyFormatContext } from '../lib/money'
import { bestMonth, CategoryBars, MonthBars, TrendLine, trendPoints, type MonthBar } from './charts'

/** Builds the bars of a chart from plain numbers, lettered J, F, M and so on. */
function months(...values: number[]): MonthBar[] {
  return values.map((value, index) => ({ label: 'JFMAMJJASOND'[index % 12], value }))
}

/** Returns the index of the month that is circled, read from which button is pressed. */
function circled(): number {
  return screen.getAllByRole('button').findIndex((button) => button.getAttribute('aria-pressed') === 'true')
}

/** Returns the coloured bar of each month, in order. */
function bars(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('button, div.absolute')].map((column) => column.firstElementChild as HTMLElement)
}

describe('bestMonth', () => {
  it('finds the highest month', () => {
    expect(bestMonth(months(10, 50, 30))).toBe(1)
  })

  it('takes the first of two months that tie', () => {
    expect(bestMonth(months(50, 10, 50))).toBe(0)
  })

  it('finds no best month when none made money', () => {
    expect(bestMonth(months(0, -20, -5))).toBeNull()
    expect(bestMonth(months(0, 0))).toBeNull()
    expect(bestMonth([])).toBeNull()
  })

  it('ignores losses, however large', () => {
    expect(bestMonth(months(-900, 1, -5))).toBe(1)
  })
})

describe('MonthBars', () => {
  it('draws a button for each month when a month can be picked', () => {
    render(<MonthBars months={[{ label: 'N', value: 800.4, title: 'November 2026: $800' }, { label: 'D', value: 1157 }]} onSelect={() => {}} />)
    expect(screen.getByRole('button', { name: 'November 2026: $800' })).toHaveAttribute('title', 'November 2026: $800')
    // A month without a title is named by its letter and its rounded value.
    expect(screen.getByRole('button', { name: 'D 1157' })).toBeInTheDocument()
  })

  it('reports the month that is clicked', async () => {
    const onSelect = vi.fn()
    render(<MonthBars months={months(10, 50, 30)} onSelect={onSelect} />)
    await userEvent.click(screen.getAllByRole('button')[2])
    expect(onSelect).toHaveBeenCalledWith(2)
  })

  it('has no buttons when a month cannot be picked', () => {
    const { container } = render(<MonthBars months={[{ label: 'D', value: 1157, title: 'December 2026: $1,157' }]} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(container.querySelector('[title="December 2026: $1,157"]')).not.toBeNull()
    expect(screen.getByText('D')).toBeInTheDocument()
  })

  it('circles the best month unless another is picked', () => {
    const { rerender } = render(<MonthBars months={months(10, 50, 30)} onSelect={() => {}} />)
    expect(circled()).toBe(1)
    rerender(<MonthBars months={months(10, 50, 30)} selected={2} onSelect={() => {}} />)
    expect(circled()).toBe(2)
    rerender(<MonthBars months={months(10, 50, 30)} selected={0} onSelect={() => {}} />)
    expect(circled()).toBe(0)
    rerender(<MonthBars months={months(10, 50, 30)} selected={null} onSelect={() => {}} />)
    expect(circled()).toBe(1)
  })

  it('circles nothing and makes no remark when no month made money', () => {
    const { container } = render(<MonthBars months={months(0, -20, -5)} note="best month" onSelect={() => {}} />)
    expect(circled()).toBe(-1)
    expect(screen.queryByText('best month')).toBeNull()
    expect(container.querySelector('svg')).toBeNull()
  })

  it('writes its remark in pen beside the circled month', () => {
    const { rerender } = render(<MonthBars months={months(10, 50, 30)} note="best month" />)
    expect(screen.getByText('best month')).toBeInTheDocument()
    rerender(<MonthBars months={months(10, 50, 30)} />)
    expect(screen.queryByText('best month')).toBeNull()
  })

  it('writes the remark on the side that has room for it', () => {
    /** Returns the classes that place the remark, for a year whose best month is the given one. */
    const side = (best: number) => {
      const values = Array.from({ length: 12 }, (_, index) => (index === best ? 100 : 10))
      const { unmount } = render(<MonthBars months={months(...values)} note="best month" />)
      const classes = (screen.getByText('best month').parentElement as HTMLElement).className
      unmount()
      return classes
    }
    expect(side(0)).toBe(side(3))
    expect(side(11)).toBe(side(8))
    expect(side(0)).not.toBe(side(11))
  })

  it('stands gains up from the baseline and hangs losses down from it', () => {
    const { container } = render(<MonthBars months={months(100, -50)} height={150} />)
    const [gain, loss] = bars(container)
    const top = (bar: HTMLElement) => Number.parseFloat(bar.style.top)
    const height = (bar: HTMLElement) => Number.parseFloat(bar.style.height)
    // The gain ends where the loss begins: on the baseline.
    expect(top(gain) + height(gain)).toBeCloseTo(top(loss))
    expect(height(gain)).toBeCloseTo(100)
    expect(height(loss)).toBeCloseTo(50)
    expect(gain.style.backgroundColor).not.toBe(loss.style.backgroundColor)
  })

  it('sizes each bar by its share of the largest swing', () => {
    const { container } = render(<MonthBars months={months(200, 100, 50)} height={100} />)
    const heights = bars(container).map((bar) => Number.parseFloat(bar.style.height))
    expect(heights[0]).toBeCloseTo(100)
    expect(heights[1]).toBeCloseTo(50)
    expect(heights[2]).toBeCloseTo(25)
  })

  it('hides the bar of a month with nothing in it', () => {
    const { container } = render(<MonthBars months={months(100, 0)} />)
    const [full, empty] = bars(container)
    expect(full.style.opacity).toBe('1')
    expect(empty.style.opacity).toBe('0')
  })

  it('gives the best month a colour of its own', () => {
    const { container } = render(<MonthBars months={months(10, 50, 30)} />)
    const colours = bars(container).map((bar) => bar.style.backgroundColor)
    expect(colours[0]).toBe(colours[2])
    expect(colours[1]).not.toBe(colours[0])
  })

  it('draws an empty chart without breaking', () => {
    const { container } = render(<MonthBars months={[]} note="best month" onSelect={() => {}} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(container.firstElementChild).not.toBeNull()
  })

  it('draws a year of nothing but zeros without breaking', () => {
    const { container } = render(<MonthBars months={months(0, 0, 0)} />)
    for (const bar of bars(container)) {
      expect(Number.isFinite(Number.parseFloat(bar.style.top))).toBe(true)
      expect(Number.isFinite(Number.parseFloat(bar.style.height))).toBe(true)
    }
  })
})

describe('CategoryBars', () => {
  const items = [
    { name: 'Rent', amount: -1200 },
    { name: 'Supplies', amount: -300 },
    { name: 'Coffee', amount: 0 },
  ]

  /** Returns how wide the swipe of each line is, as the share written in its style. */
  function shares(): number[] {
    return screen.getAllByRole('listitem').map((line) => Number(/([\d.]+)%/.exec((line.querySelector('[aria-hidden="true"]') as HTMLElement).style.width)?.[1]))
  }

  it('lists each name with its amount, without a sign', () => {
    render(<CategoryBars items={items} />)
    const lines = screen.getAllByRole('listitem')
    expect(lines).toHaveLength(3)
    expect(lines[0]).toHaveTextContent('Rent')
    expect(lines[0]).toHaveTextContent('$1,200.00')
    expect(lines[0].textContent).not.toMatch(/[-−+]/)
    expect(lines[2]).toHaveTextContent('$0.00')
  })

  it('writes the amounts in the currency of the open account', () => {
    render(
      <MoneyFormatContext.Provider value={{ currency: 'GBP', locale: 'en-GB' }}>
        <CategoryBars items={items} />
      </MoneyFormatContext.Provider>,
    )
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('£1,200.00')
  })

  it('makes each swipe as long as its share of the largest amount', () => {
    render(<CategoryBars items={items} />)
    const [rent, supplies, coffee] = shares()
    expect(supplies).toBeCloseTo(rent / 4)
    expect(coffee).toBe(0)
  })

  it('measures by size, so income and spending can share a chart', () => {
    render(<CategoryBars items={[{ name: 'Sales', amount: 500 }, { name: 'Refunds', amount: -500 }]} />)
    const [sales, refunds] = shares()
    expect(sales).toBe(refunds)
  })

  it('draws lines of nothing but zeros without breaking', () => {
    render(<CategoryBars items={[{ name: 'Rent', amount: 0 }]} />)
    expect(shares()).toEqual([0])
  })

  it('is plain text when a line cannot be picked', () => {
    render(<CategoryBars items={items} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('reports the line that is clicked', async () => {
    const onSelect = vi.fn()
    render(<CategoryBars items={items} onSelect={onSelect} />)
    await userEvent.click(within(screen.getAllByRole('listitem')[1]).getByRole('button', { name: /Supplies/ }))
    expect(onSelect).toHaveBeenCalledWith({ name: 'Supplies', amount: -300 })
  })

  it('takes the colour of its swipes', () => {
    render(<CategoryBars items={items} color="var(--leaf)" />)
    expect((screen.getAllByRole('listitem')[0].querySelector('[aria-hidden="true"]') as HTMLElement).style.backgroundColor).toBe('var(--leaf)')
  })

  it('draws an empty list for no items', () => {
    render(<CategoryBars items={[]} />)
    expect(screen.getByRole('list')).toBeEmptyDOMElement()
  })
})

describe('trendPoints', () => {
  it('has no line to draw through fewer than two values', () => {
    expect(trendPoints([], 300, 64)).toEqual([])
    expect(trendPoints([5], 300, 64)).toEqual([])
  })

  it('runs from the left edge to the right edge, inside the inset', () => {
    const points = trendPoints([1, 2, 3], 300, 64)
    expect(points.map(([x]) => x)).toEqual([7, 150, 293])
  })

  it('puts the highest value at the top and the lowest at the bottom', () => {
    const points = trendPoints([0, 100, 50], 300, 64)
    expect(points.map(([, y]) => y)).toEqual([57, 7, 32])
  })

  it('draws a flat line for values that are all the same', () => {
    const ys = trendPoints([5, 5, 5], 300, 64).map(([, y]) => y)
    expect(new Set(ys).size).toBe(1)
    expect(Number.isFinite(ys[0])).toBe(true)
  })

  it('takes another inset', () => {
    expect(trendPoints([0, 10], 100, 40, 0)).toEqual([
      [0, 40],
      [100, 0],
    ])
  })
})

describe('TrendLine', () => {
  it('reads out its values, rounded, under the name it is given', () => {
    render(<TrendLine values={[10.4, 20.6, -5]} label="Profit by month" />)
    expect(screen.getByRole('img', { name: 'Profit by month: 10, 21, -5' })).toBeInTheDocument()
  })

  it('is called "Trend" when it has no name', () => {
    render(<TrendLine values={[1, 2]} />)
    expect(screen.getByRole('img', { name: 'Trend: 1, 2' })).toBeInTheDocument()
  })

  it('draws a line through every value with a dot on the latest', () => {
    const { container } = render(<TrendLine values={[1, 5, 3]} />)
    const points = container.querySelector('polyline')?.getAttribute('points')?.split(' ') ?? []
    expect(points).toHaveLength(3)
    const [x, y] = points[2].split(',').map(Number)
    expect(Number(container.querySelector('circle')?.getAttribute('cx'))).toBeCloseTo(x, 0)
    expect(Number(container.querySelector('circle')?.getAttribute('cy'))).toBeCloseTo(y, 0)
  })

  it('keeps the dot round at any width, by drawing it with a stroke that does not stretch', () => {
    const dot = render(<TrendLine values={[1, 5, 3]} />).container.querySelector('circle')
    expect(dot?.getAttribute('vector-effect')).toBe('non-scaling-stroke')
    expect(dot?.getAttribute('stroke-width')).toBe('10')
  })

  it('draws a dashed line at zero only when the values cross it', () => {
    const crossing = render(<TrendLine values={[-10, 30]} height={64} />)
    const zero = crossing.container.querySelector('line')
    expect(zero).not.toBeNull()
    // Zero sits a quarter of the way up from the lowest value, between the two points.
    expect(Number(zero?.getAttribute('y1'))).toBeCloseTo(7 + 50 * 0.75)
    expect(zero?.getAttribute('y1')).toBe(zero?.getAttribute('y2'))

    expect(render(<TrendLine values={[10, 30]} />).container.querySelector('line')).toBeNull()
    expect(render(<TrendLine values={[-10, -30]} />).container.querySelector('line')).toBeNull()
    expect(render(<TrendLine values={[0, 30]} />).container.querySelector('line')).toBeNull()
  })

  it('draws no line and no dot for fewer than two values', () => {
    for (const values of [[], [42]]) {
      const { container, unmount } = render(<TrendLine values={values} />)
      expect(container.querySelector('polyline')?.getAttribute('points')).toBe('')
      expect(container.querySelector('circle')).toBeNull()
      expect(container.querySelector('line')).toBeNull()
      unmount()
    }
  })

  it('is as tall as asked', () => {
    const { container } = render(<TrendLine values={[1, 2]} height={90} />)
    expect((container.querySelector('svg') as SVGElement).style.height).toBe('90px')
  })
})
