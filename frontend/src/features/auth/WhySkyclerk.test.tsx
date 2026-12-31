//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { REASONS, WhySkyclerk } from './WhySkyclerk'

describe('WhySkyclerk', () => {
  it('lists every reason with what stands behind it', () => {
    render(<WhySkyclerk className="flex" />)
    const section = screen.getByRole('region', { name: 'Why Skyclerk?' })
    expect(within(section).getByRole('heading', { level: 2 })).toHaveTextContent('Why Skyclerk?')
    expect(section).toHaveTextContent('We have a few good reasons:')
    const items = within(section).getAllByRole('listitem')
    expect(items).toHaveLength(3)
    REASONS.forEach((reason, index) => {
      expect(items[index]).toHaveTextContent(reason.claim)
      expect(items[index]).toHaveTextContent(reason.proof)
    })
    expect(section).toHaveTextContent('Millions managed every day.')
    expect(section).toHaveTextContent('Great customer service.')
    expect(section).toHaveTextContent('Always secure. Always reliable.')
  })

  it('takes the classes that decide where it shows', () => {
    render(<WhySkyclerk className="hidden md:flex" />)
    expect(screen.getByTestId('why-skyclerk')).toHaveClass('hidden', 'md:flex')
  })
})
