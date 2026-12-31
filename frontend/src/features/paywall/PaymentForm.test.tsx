//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { loadStripe } from '@stripe/stripe-js'
import { screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { accountKey } from '../../api/core'
import { track } from '../../lib/analytics'
import type { PlanName } from '../../lib/config'
import { renderScreen } from '../../test/render'
import { fail, NO_CONTENT, type Handler, type Reply } from '../../test/server'
import { PaymentForm, paymentWords } from './PaymentForm'
import { billingFixture, fakeStripe, paywallServer, type FakeStripe } from './testing'
import { CARD_PROBLEM, STRIPE_PROBLEM } from './useCardFields'

// Stripe's real script must never load in a test, and no card may ever leave one.
vi.mock('@stripe/stripe-js', () => ({ loadStripe: vi.fn() }))
vi.mock('../../lib/analytics', async (original) => ({ ...(await original<typeof import('../../lib/analytics')>()), track: vi.fn() }))

const TOKEN_ROUTE = 'POST /api/v3/1/account/stripe-token'

let fake: FakeStripe

beforeEach(() => {
  fake = fakeStripe()
  vi.mocked(loadStripe).mockReset()
  vi.mocked(loadStripe).mockResolvedValue(fake.stripe)
  vi.mocked(track).mockReset()
})

interface FormOptions {
  plan?: PlanName
  updatesCard?: boolean
  fromSettings?: boolean
  noWaysOut?: boolean
  /** What the server says to the token. */
  answer?: Handler
  /** Leaves the form before Stripe's boxes are in. */
  early?: boolean
}

/** Draws the card form and waits until Stripe's boxes are in. */
async function renderForm({ plan = 'Yearly', updatesCard = false, fromSettings = false, noWaysOut = false, answer = NO_CONTENT, early = false }: FormOptions = {}) {
  const server = paywallServer({ billing: { status: 'Expired' }, routes: { [TOKEN_ROUTE]: answer } })
  const view = renderScreen(<PaymentForm plan={plan} updatesCard={updatesCard} fromSettings={fromSettings} noWaysOut={noWaysOut} />, { route: '/paywall/payment' })
  await screen.findByTestId('payment-submit')
  if (!early) await waitFor(() => expect(screen.getByTestId('card-fields')).toHaveAttribute('data-status', 'ready'))
  return { ...view, server }
}

describe('paymentWords', () => {
  it('says what a new yearly plan charges and when', () => {
    const words = paymentWords('Yearly', false)
    expect(words.headline).toBe('You picked the yearly plan.')
    expect(words.detail).toBe('We’ll charge your card $60 now and $60 each year after that. If you ever change your mind you can cancel any time, no questions asked.')
  })

  it('says what a new monthly plan charges and when', () => {
    const words = paymentWords('Monthly', false)
    expect(words.headline).toBe('You picked the monthly plan.')
    expect(words.detail).toContain('$6 now and $6 every month after that')
  })

  it('promises no new plan and no charge when only the card changes', () => {
    const words = paymentWords('Monthly', true)
    expect(words.headline).toBe('A new card for your plan.')
    expect(words.detail).toBe('This card replaces the one on file. Your Monthly plan, $6 a month, carries on with it.')
    expect(words.detail).not.toContain('now')
  })
})

describe('PaymentForm', () => {
  it('shows the plan, the three card boxes and what will be charged', async () => {
    await renderForm()
    expect(screen.getByTestId('screen-title')).toHaveTextContent('You picked the yearly plan.')
    expect(screen.getByRole('img', { name: '$60' })).toBeInTheDocument()
    expect(screen.getByTestId('plan-hero')).toHaveTextContent('We’ll charge your card $60 now and $60 each year after that.')
    for (const box of ['card-number', 'card-expiry', 'card-cvc']) expect(screen.getByTestId(box)).toBeInTheDocument()
    expect(screen.getByTestId('payment-submit')).toHaveTextContent('Pay $60')
    expect(screen.getByTestId('payment-submit')).toBeEnabled()
    expect(screen.getByTestId('payment-terms')).toHaveTextContent('Charged in US dollars: $60 today, then again every year until you cancel.')
    expect(screen.queryByTestId('form-error')).not.toBeInTheDocument()
  })

  it('shows the monthly plan in its own words', async () => {
    await renderForm({ plan: 'Monthly' })
    expect(screen.getByTestId('screen-title')).toHaveTextContent('You picked the monthly plan.')
    expect(screen.getByTestId('payment-submit')).toHaveTextContent('Pay $6')
    expect(screen.getByTestId('payment-terms')).toHaveTextContent('$6 today, then again every month until you cancel.')
  })

  it('leads back to the plans with this plan still chosen', async () => {
    await renderForm({ plan: 'Monthly' })
    expect(screen.getByTestId('payment-other-plan')).toHaveAttribute('href', '/paywall/plans?plan=Monthly')
    expect(screen.getByTestId('payment-other-plan')).toHaveTextContent('Choose another plan')
    expect(screen.getByRole('link', { name: /^Plans/ })).toHaveAttribute('href', '/paywall/plans?plan=Monthly')
  })

  it('leads back to the settings for someone who came from there', async () => {
    await renderForm({ fromSettings: true })
    expect(screen.getByRole('link', { name: /^Settings/ })).toHaveAttribute('href', '/settings/billing')
    expect(screen.getByTestId('payment-other-plan')).toHaveAttribute('href', '/paywall/plans?plan=Yearly&back=settings')
  })

  it('keeps the button off until Stripe’s boxes are in', async () => {
    vi.mocked(loadStripe).mockReturnValue(new Promise(() => {}))
    const { user, server } = await renderForm({ early: true })
    expect(screen.getByTestId('payment-submit')).toBeDisabled()
    expect(screen.getByRole('status', { name: 'Loading the card form' })).toBeInTheDocument()
    await user.click(screen.getByTestId('payment-submit'))
    expect(server.calls(TOKEN_ROUTE)).toHaveLength(0)
  })

  it('says so when the card form cannot load, and loads it again when asked', async () => {
    vi.mocked(loadStripe).mockRejectedValueOnce(new Error('blocked'))
    const { user } = await renderForm({ early: true })
    expect(await screen.findByText(STRIPE_PROBLEM)).toBeInTheDocument()
    expect(screen.getByTestId('payment-submit')).toBeDisabled()
    await user.click(screen.getByTestId('card-retry'))
    await waitFor(() => expect(screen.getByTestId('payment-submit')).toBeEnabled())
  })

  it('hands the card to Stripe and only the token and the plan to the server, then says thank you', async () => {
    const { user, server, location } = await renderForm()
    await user.click(screen.getByTestId('payment-submit'))
    await waitFor(() => expect(location()).toBe('/paywall/success'))
    expect(fake.createToken).toHaveBeenCalledTimes(1)
    expect(fake.createToken).toHaveBeenCalledWith(fake.boxes.cardNumber)
    expect(server.calls(TOKEN_ROUTE)).toHaveLength(1)
    expect(server.calls(TOKEN_ROUTE)[0].body).toEqual({ token: 'tok_test_1', plan: 'Yearly' })
    expect(track).toHaveBeenCalledWith('account-stripe-token')
  })

  it('sends the monthly plan when that is the one, and goes back to the settings afterwards', async () => {
    const { user, server, location } = await renderForm({ plan: 'Monthly', fromSettings: true })
    await user.click(screen.getByTestId('payment-submit'))
    await waitFor(() => expect(location()).toBe('/paywall/success?back=settings'))
    expect(server.calls(TOKEN_ROUTE)[0].body).toEqual({ token: 'tok_test_1', plan: 'Monthly' })
  })

  it('marks the billing it had loaded as old once the card is taken, so no screen still says payment is due', async () => {
    const { user, client, location } = await renderForm()
    const key = accountKey('billing', 'details')
    client.setQueryData(key, billingFixture({ status: 'Expired' }))
    expect(client.getQueryState(key)?.isInvalidated).toBe(false)
    await user.click(screen.getByTestId('payment-submit'))
    await waitFor(() => expect(location()).toBe('/paywall/success'))
    expect(client.getQueryState(key)?.isInvalidated).toBe(true)
  })

  it('shows what Stripe says is wrong with the card and sends nothing to the server', async () => {
    fake.createToken.mockResolvedValueOnce({ error: { message: 'Your card number is incomplete.' } })
    const { user, server, location } = await renderForm()
    await user.click(screen.getByTestId('payment-submit'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('Your card number is incomplete.')
    expect(server.calls(TOKEN_ROUTE)).toHaveLength(0)
    expect(location()).toBe('/paywall/payment')
    expect(screen.getByTestId('payment-submit')).toBeEnabled()
    expect(track).not.toHaveBeenCalled()
  })

  it('uses its own words when Stripe refuses without a reason or cannot be reached', async () => {
    fake.createToken.mockResolvedValueOnce({ error: {} })
    const { user } = await renderForm()
    await user.click(screen.getByTestId('payment-submit'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent(CARD_PROBLEM)

    fake.createToken.mockRejectedValueOnce(new Error('network'))
    await user.click(screen.getByTestId('payment-submit'))
    await waitFor(() => expect(fake.createToken).toHaveBeenCalledTimes(2))
    expect(await screen.findByTestId('form-error')).toHaveTextContent(CARD_PROBLEM)
  })

  it('shows the bank’s reason when the server passes one on, and lets the person try again', async () => {
    const { user, server, location } = await renderForm({ answer: fail('Your card was declined.') })
    await user.click(screen.getByTestId('payment-submit'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('Your card was declined.')
    expect(location()).toBe('/paywall/payment')

    server.on({ [TOKEN_ROUTE]: NO_CONTENT })
    await user.click(screen.getByTestId('payment-submit'))
    await waitFor(() => expect(location()).toBe('/paywall/success'))
    expect(fake.createToken).toHaveBeenCalledTimes(2)
  })

  it('says whom to ask when the server fails without a reason', async () => {
    const { user, location } = await renderForm({ answer: { status: 500 } })
    await user.click(screen.getByTestId('payment-submit'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent(CARD_PROBLEM)
    expect(screen.getByTestId('form-error')).toHaveTextContent('help@skyclerk.com')
    expect(location()).toBe('/paywall/payment')
  })

  it('clears an old problem while it tries again', async () => {
    fake.createToken.mockResolvedValueOnce({ error: { message: 'Your card number is incomplete.' } })
    let answer: (reply: Reply) => void = () => {}
    const { user } = await renderForm({ answer: () => new Promise((resolve) => (answer = resolve)) })
    await user.click(screen.getByTestId('payment-submit'))
    await screen.findByTestId('form-error')
    await user.click(screen.getByTestId('payment-submit'))
    await waitFor(() => expect(screen.queryByTestId('form-error')).not.toBeInTheDocument())
    answer(NO_CONTENT)
  })

  it('charges once however often the button is pressed, and shows it is working', async () => {
    let answer: (reply: Reply) => void = () => {}
    const { user, server, location } = await renderForm({ answer: () => new Promise((resolve) => (answer = resolve)) })
    const button = screen.getByTestId('payment-submit')
    await user.click(button)
    await user.click(button)
    await waitFor(() => expect(server.calls(TOKEN_ROUTE)).toHaveLength(1))
    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(fake.createToken).toHaveBeenCalledTimes(1)
    answer(NO_CONTENT)
    await waitFor(() => expect(location()).toBe('/paywall/success'))
    expect(server.calls(TOKEN_ROUTE)).toHaveLength(1)
  })

  it('promises no charge and no other plan when only the card changes', async () => {
    const { user, server, location } = await renderForm({ plan: 'Monthly', updatesCard: true })
    expect(screen.getByTestId('screen-title')).toHaveTextContent('A new card for your plan.')
    expect(screen.getByTestId('payment-submit')).toHaveTextContent('Save this card')
    expect(screen.getByTestId('payment-terms')).toHaveTextContent('Nothing is charged for changing the card.')
    expect(screen.queryByTestId('payment-other-plan')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('payment-submit'))
    await waitFor(() => expect(location()).toBe('/paywall/success'))
    expect(server.calls(TOKEN_ROUTE)[0].body).toEqual({ token: 'tok_test_1', plan: 'Monthly' })
  })

  it('offers the ways out unless told that nothing is due', async () => {
    const due = await renderForm()
    expect(screen.getByTestId('ways-out')).toBeInTheDocument()
    due.unmount()
    await renderForm({ noWaysOut: true })
    expect(screen.queryByTestId('ways-out')).not.toBeInTheDocument()
  })
})
