//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { loadStripe } from '@stripe/stripe-js'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { config } from '../../lib/config'
import { fakeStripe, type FakeStripe } from './testing'
import { CARD_PROBLEM, cardStyle, NOT_READY_PROBLEM, STRIPE_PROBLEM, useCardFields, type TokenResult } from './useCardFields'

// Stripe's real script must never load in a test.
vi.mock('@stripe/stripe-js', () => ({ loadStripe: vi.fn() }))

let fake: FakeStripe
let lastResult: TokenResult | null = null

/** A form that shows everything the hook returns. `boxes` leaves a box out, to show the hook waits for all three. */
function Harness({ boxes = 3 }: { boxes?: number }) {
  const card = useCardFields()
  return (
    <div>
      <div ref={card.mount.number} data-testid="number" />
      <div ref={card.mount.expiry} data-testid="expiry" />
      {boxes === 3 && <div ref={card.mount.cvc} data-testid="cvc" />}
      <p data-testid="status">{card.status}</p>
      <p data-testid="problem">{card.problem ?? ''}</p>
      <p data-testid="problems">{JSON.stringify(card.problems)}</p>
      <button onClick={() => void card.createToken().then((result) => (lastResult = result))}>pay</button>
      <button onClick={card.retry}>retry</button>
    </div>
  )
}

/** Draws the form and waits until Stripe's boxes are in. */
async function renderReady() {
  const view = render(<Harness />)
  await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'))
  return view
}

beforeEach(() => {
  fake = fakeStripe()
  lastResult = null
  vi.mocked(loadStripe).mockReset()
  vi.mocked(loadStripe).mockResolvedValue(fake.stripe)
})

describe('useCardFields', () => {
  it('loads Stripe with the public key and draws the three boxes', async () => {
    render(<Harness />)
    expect(screen.getByTestId('status')).toHaveTextContent('loading')
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'))

    expect(loadStripe).toHaveBeenCalledWith(config.stripeKey)
    expect(fake.boxes.cardNumber.mount).toHaveBeenCalledWith(screen.getByTestId('number'))
    expect(fake.boxes.cardExpiry.mount).toHaveBeenCalledWith(screen.getByTestId('expiry'))
    expect(fake.boxes.cardCvc.mount).toHaveBeenCalledWith(screen.getByTestId('cvc'))
    expect(fake.boxes.cardNumber.options).toMatchObject({ showIcon: true })
    expect(fake.boxes.cardCvc.options).toMatchObject({ placeholder: '123' })
    expect(fake.boxes.cardNumber.options.style).toMatchObject({ base: { fontSize: '17px' } })
    expect(screen.getByTestId('problem')).toBeEmptyDOMElement()
  })

  it('waits until all three boxes have a place on the page', async () => {
    render(<Harness boxes={2} />)
    await Promise.resolve()
    expect(loadStripe).not.toHaveBeenCalled()
    expect(screen.getByTestId('status')).toHaveTextContent('loading')
  })

  it('shows what Stripe says about a box and clears it once the box is right', async () => {
    await renderReady()
    act(() => fake.boxes.cardNumber.emit('change', { error: { message: 'Your card number is invalid.' } }))
    act(() => fake.boxes.cardExpiry.emit('change', { error: { message: 'Your card’s expiration date is in the past.' } }))
    act(() => fake.boxes.cardCvc.emit('change', { error: { message: 'Your card’s security code is incomplete.' } }))
    expect(JSON.parse(screen.getByTestId('problems').textContent ?? '{}')).toEqual({
      number: 'Your card number is invalid.',
      expiry: 'Your card’s expiration date is in the past.',
      cvc: 'Your card’s security code is incomplete.',
    })
    act(() => fake.boxes.cardNumber.emit('change', { complete: true }))
    expect(JSON.parse(screen.getByTestId('problems').textContent ?? '{}').number).toBeUndefined()
  })

  it('hands the card to Stripe through the number box and returns the token', async () => {
    await renderReady()
    await userEvent.setup().click(screen.getByText('pay'))
    await waitFor(() => expect(lastResult).toEqual({ token: 'tok_test_1' }))
    expect(fake.createToken).toHaveBeenCalledTimes(1)
    expect(fake.createToken).toHaveBeenCalledWith(fake.boxes.cardNumber)
  })

  it('returns Stripe’s own words for a card it refuses', async () => {
    fake.createToken.mockResolvedValue({ error: { message: 'Your card number is incomplete.' } })
    await renderReady()
    await userEvent.setup().click(screen.getByText('pay'))
    await waitFor(() => expect(lastResult).toEqual({ error: 'Your card number is incomplete.' }))
  })

  it('has words of its own when Stripe gives none, or cannot be reached', async () => {
    fake.createToken.mockResolvedValueOnce({ error: {} })
    await renderReady()
    const user = userEvent.setup()
    await user.click(screen.getByText('pay'))
    await waitFor(() => expect(lastResult).toEqual({ error: CARD_PROBLEM }))

    lastResult = null
    fake.createToken.mockRejectedValueOnce(new Error('network'))
    await user.click(screen.getByText('pay'))
    await waitFor(() => expect(lastResult).toEqual({ error: CARD_PROBLEM }))
    expect(CARD_PROBLEM).toContain('help@skyclerk.com')
  })

  it('refuses to send a card before the boxes are there', async () => {
    vi.mocked(loadStripe).mockReturnValue(new Promise(() => {}))
    render(<Harness />)
    await userEvent.setup().click(screen.getByText('pay'))
    await waitFor(() => expect(lastResult).toEqual({ error: NOT_READY_PROBLEM }))
    expect(fake.createToken).not.toHaveBeenCalled()
  })

  it.each([
    ['is refused', () => vi.mocked(loadStripe).mockRejectedValueOnce(new Error('Failed to load Stripe.js'))],
    ['comes back empty', () => vi.mocked(loadStripe).mockResolvedValueOnce(null)],
  ])('says so when the script %s, and loads it again on retry', async (_name, breakIt) => {
    breakIt()
    render(<Harness />)
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('failed'))
    expect(screen.getByTestId('problem')).toHaveTextContent(STRIPE_PROBLEM)

    await userEvent.setup().click(screen.getByText('retry'))
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'))
    expect(loadStripe).toHaveBeenCalledTimes(2)
    expect(fake.boxes.cardNumber.mount).toHaveBeenCalled()
  })

  it('takes the boxes away when the form leaves the page', async () => {
    const { unmount } = await renderReady()
    unmount()
    expect(fake.boxes.cardNumber.destroy).toHaveBeenCalledTimes(1)
    expect(fake.boxes.cardExpiry.destroy).toHaveBeenCalledTimes(1)
    expect(fake.boxes.cardCvc.destroy).toHaveBeenCalledTimes(1)
  })

  it('draws nothing when the form left before Stripe arrived', async () => {
    let arrive: (stripe: typeof fake.stripe) => void = () => {}
    vi.mocked(loadStripe).mockReturnValue(new Promise((resolve) => (arrive = resolve)))
    const { unmount } = render(<Harness />)
    await waitFor(() => expect(loadStripe).toHaveBeenCalled())
    unmount()
    arrive(fake.stripe)
    await Promise.resolve()
    expect(fake.boxes.cardNumber).toBeUndefined()
  })

  it('gives the boxes the page’s colours again when the device switches between light and dark', async () => {
    let onChange: (() => void) | null = null
    vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: false,
      addEventListener: (_event: string, handler: () => void) => (onChange = handler),
      removeEventListener: () => (onChange = null),
    } as unknown as MediaQueryList)
    const { unmount } = await renderReady()
    expect(onChange).not.toBeNull()
    act(() => onChange?.())
    expect(fake.boxes.cardNumber.update).toHaveBeenCalledWith({ style: expect.objectContaining({ base: expect.any(Object) }) })
    expect(fake.boxes.cardCvc.update).toHaveBeenCalledTimes(1)
    unmount()
    expect(onChange).toBeNull()
  })
})

describe('cardStyle', () => {
  it('reads the colours of the surface the boxes stand on', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => ({ color: `colour-of-${(element as HTMLElement).className}` }) as CSSStyleDeclaration)
    expect(cardStyle(host)).toMatchObject({
      base: { color: 'colour-of-text-ink', iconColor: 'colour-of-text-ink', '::placeholder': { color: 'colour-of-text-ink2' } },
      invalid: { color: 'colour-of-text-out', iconColor: 'colour-of-text-out' },
    })
    // The probes it measured with are gone again.
    expect(host).toBeEmptyDOMElement()
    host.remove()
  })

  it('leaves a colour out when the browser cannot say what it is', () => {
    const host = document.createElement('div')
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({ color: '' } as CSSStyleDeclaration)
    expect(cardStyle(host).base?.color).toBeUndefined()
  })
})
