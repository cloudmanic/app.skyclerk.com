//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { CardFields } from './CardFields'
import type { CardFields as CardFieldsState } from './useCardFields'

/** Builds the card form in one state. */
function cardIn(values: Partial<CardFieldsState> = {}): CardFieldsState {
  return {
    status: 'ready',
    problem: null,
    problems: {},
    mount: { number: vi.fn(), expiry: vi.fn(), cvc: vi.fn() },
    createToken: vi.fn(),
    retry: vi.fn(),
    ...values,
  }
}

describe('CardFields', () => {
  it('draws a labelled place for each box and hands it to the hook', () => {
    const card = cardIn()
    render(<CardFields card={card} />)
    expect(screen.getByText('Card')).toBeInTheDocument()
    expect(screen.getByText('Expires')).toBeInTheDocument()
    expect(screen.getByText('CVC')).toBeInTheDocument()
    expect(card.mount.number).toHaveBeenCalledWith(screen.getByTestId('card-number'))
    expect(card.mount.expiry).toHaveBeenCalledWith(screen.getByTestId('card-expiry'))
    expect(card.mount.cvc).toHaveBeenCalledWith(screen.getByTestId('card-cvc'))
    expect(screen.getByTestId('card-fields')).toHaveAttribute('data-status', 'ready')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('names the cards it takes and says where the number goes', () => {
    render(<CardFields card={cardIn()} />)
    expect(screen.getByText(/Visa, Mastercard, American Express and Discover/)).toBeInTheDocument()
    expect(screen.getByText(/Skyclerk never sees or keeps the number/)).toBeInTheDocument()
  })

  it('shows it is loading until Stripe arrives', () => {
    render(<CardFields card={cardIn({ status: 'loading' })} />)
    expect(screen.getByRole('status', { name: 'Loading the card form' })).toBeInTheDocument()
  })

  it('shows what is wrong with a box under that box', () => {
    render(<CardFields card={cardIn({ problems: { number: 'Your card number is invalid.', cvc: 'Your card’s security code is incomplete.' } })} />)
    const alerts = screen.getAllByRole('alert')
    expect(alerts).toHaveLength(2)
    expect(alerts[0]).toHaveTextContent('Your card number is invalid.')
    expect(alerts[1]).toHaveTextContent('Your card’s security code is incomplete.')
  })

  it('says why the form did not load and tries again when asked', async () => {
    const card = cardIn({ status: 'failed', problem: 'The card form could not load.' })
    render(<CardFields card={card} />)
    expect(screen.getByRole('alert')).toHaveTextContent('The card form could not load.')
    await userEvent.setup().click(screen.getByTestId('card-retry'))
    expect(card.retry).toHaveBeenCalledTimes(1)
  })
})
