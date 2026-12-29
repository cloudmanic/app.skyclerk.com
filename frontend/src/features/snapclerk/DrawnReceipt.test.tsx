//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { DrawnReceipt, tornPaperPath } from './DrawnReceipt'

describe('tornPaperPath', () => {
  it('draws straight sides and a closed outline', () => {
    const path = tornPaperPath(4)
    expect(path.startsWith('M0 96 L0 0 L100 0 L100 96')).toBe(true)
    expect(path.endsWith('Z')).toBe(true)
  })

  it('draws one point down and one back up for every tooth', () => {
    expect(tornPaperPath(4)).toBe('M0 96 L0 0 L100 0 L100 96 L87.50 100 L75.00 96 L62.50 100 L50.00 96 L37.50 100 L25.00 96 L12.50 100 L0.00 96 Z')
  })

  it('never draws fewer than three teeth', () => {
    expect(tornPaperPath(1)).toBe(tornPaperPath(3))
    expect(tornPaperPath(0).match(/ 100/g)).toHaveLength(3)
  })

  it('ends the bottom edge at the left side', () => {
    expect(tornPaperPath(12)).toContain('L0.00 96 Z')
  })
})

describe('DrawnReceipt', () => {
  it('draws the shop, what was bought and the total', () => {
    render(<DrawnReceipt />)
    const receipt = screen.getByTestId('drawn-receipt')
    expect(receipt).toHaveTextContent('BLUEBIRD')
    expect(receipt).toHaveTextContent('Latte4.50')
    expect(receipt).toHaveTextContent('Total14.75')
  })

  it('is a picture, hidden from screen readers', () => {
    render(<DrawnReceipt />)
    expect(screen.getByTestId('drawn-receipt')).toHaveAttribute('aria-hidden', 'true')
  })

  it('grows with its scale', () => {
    render(<DrawnReceipt scale={2} />)
    expect(screen.getByTestId('drawn-receipt')).toHaveStyle({ width: '224px', fontSize: '19px' })
  })
})
