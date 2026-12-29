//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { StatusKey, Steps } from './HowItWorks'

describe('Steps', () => {
  it('lists the three steps in order, each with its number', () => {
    const { container } = renderScreen(<Steps />)
    const text = container.textContent ?? ''
    expect(text.indexOf('1Snap the receipt')).toBeGreaterThanOrEqual(0)
    expect(text.indexOf('2We read it')).toBeGreaterThan(text.indexOf('1Snap the receipt'))
    expect(text.indexOf('3It lands in your ledger')).toBeGreaterThan(text.indexOf('2We read it'))
    expect(screen.getByText('A photo or a PDF. Crumpled is fine.')).toBeInTheDocument()
    expect(screen.getByText('Who, when, how much and what for.')).toBeInTheDocument()
    expect(screen.getByText('With the receipt attached, ready for tax time.')).toBeInTheDocument()
  })

  it('has no heading unless given one', () => {
    renderScreen(<Steps />)
    expect(screen.queryByRole('heading')).toBeNull()
  })

  it('shows the heading it is given', () => {
    renderScreen(<Steps title="How it works" />)
    expect(screen.getByRole('heading', { name: 'How it works' })).toBeInTheDocument()
  })
})

describe('StatusKey', () => {
  it('explains each of the three states', () => {
    renderScreen(<StatusKey />)
    const key = within(screen.getByTestId('status-key'))
    expect(key.getByRole('heading', { name: 'What the marks mean' })).toBeInTheDocument()
    expect(key.getByText('Pending')).toBeInTheDocument()
    expect(key.getByText('We have it and are reading it.')).toBeInTheDocument()
    expect(key.getByText('Processed')).toBeInTheDocument()
    expect(key.getByText('Read and filed in your ledger.')).toBeInTheDocument()
    expect(key.getByText('Rejected')).toBeInTheDocument()
    expect(key.getByText(/We could not read it/)).toBeInTheDocument()
  })

  it('draws the pen sign of each state', () => {
    renderScreen(<StatusKey />)
    const signs = [...screen.getByTestId('status-key').querySelectorAll('svg[viewBox]')].map((sign) => sign.getAttribute('viewBox'))
    expect(signs.slice(0, 3)).toEqual(['0 0 26 28', '0 0 22 18', '0 0 20 20'])
  })

  it('leads to support', () => {
    renderScreen(<StatusKey />)
    expect(screen.getByTestId('snapclerk-help')).toHaveAttribute('href', '/support')
  })
})
