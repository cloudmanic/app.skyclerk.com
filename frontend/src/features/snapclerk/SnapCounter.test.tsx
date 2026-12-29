//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SnapCounter } from './SnapCounter'

/** Draws the counter and returns its text on one line. */
function counterText(used: number, limit: number | null = 100): string {
  render(<SnapCounter used={used} limit={limit} />)
  return screen.getByTestId('snap-counter').textContent?.replace(/\s+/g, ' ').trim() ?? ''
}

describe('SnapCounter', () => {
  it('counts from nothing used', () => {
    expect(counterText(0)).toBe('0 of 100 used this month.100 to go')
    expect(screen.queryByTestId('snap-counter-more')).toBeNull()
  })

  it('says how many are used and how many are left', () => {
    expect(counterText(3)).toBe('3 of 100 used this month.97 to go')
  })

  it('draws the count heavy and the rest plain', () => {
    render(<SnapCounter used={3} limit={100} />)
    expect(screen.getByText('3 of 100').tagName).toBe('STRONG')
    expect(screen.getByText('97 to go')).toBeInTheDocument()
  })

  it('draws the tally strokes', () => {
    const { container } = render(<SnapCounter used={3} limit={100} />)
    expect(container.querySelectorAll('svg path')).toHaveLength(3)
  })

  it('still counts down with one left', () => {
    expect(counterText(99)).toBe('99 of 100 used this month.1 to go')
  })

  it('says the month is used up at the limit', () => {
    expect(counterText(100)).toContain('100 of 100 used this month.all used')
    expect(screen.getByTestId('snap-counter-more')).toHaveTextContent('That is all 100 for this month. The count starts again on the 1st.')
  })

  it('says by how much the month is over', () => {
    expect(counterText(120)).toContain('120 of 100 used this month.20 over')
    expect(screen.getByTestId('snap-counter-more')).toHaveTextContent('That is 20 more than the 100 a month includes.')
  })

  it('counts plain snaps without a limit', () => {
    expect(counterText(12, null)).toBe('12 snaps used this month.')
  })
})
