//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { loadStripe } from '@stripe/stripe-js'
import { screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../../test/render'
import { fail, NO_CONTENT, type Reply } from '../../test/server'
import { PaymentScreen } from './PaymentScreen'
import { fakeStripe, MEMBER_ME, paywallServer, STRIPE_PLAN, type FakeStripe } from './testing'

// Stripe's real script must never load in a test, and no card may ever leave one.
vi.mock('@stripe/stripe-js', () => ({ loadStripe: vi.fn() }))

const TOKEN_ROUTE = 'POST /api/v3/1/account/stripe-token'

let fake: FakeStripe

beforeEach(() => {
  fake = fakeStripe()
  vi.mocked(loadStripe).mockReset()
  vi.mocked(loadStripe).mockResolvedValue(fake.stripe)
})

/** Draws the payment step at an address, for a business in some state. */
function renderPayment(route: string, options: Parameters<typeof paywallServer>[0] = { billing: { status: 'Expired' } }) {
  const server = paywallServer({ ...options, routes: { [TOKEN_ROUTE]: NO_CONTENT, ...options.routes } })
  return { ...renderScreen(<PaymentScreen />, { route }), server }
}

describe('PaymentScreen', () => {
  it.each([
    ['no plan', '/paywall/payment', '/paywall/plans'],
    ['an empty plan', '/paywall/payment?plan=', '/paywall/plans'],
    ['a plan it does not know', '/paywall/payment?plan=Lifetime', '/paywall/plans'],
    ['a plan in the wrong case', '/paywall/payment?plan=yearly', '/paywall/plans'],
    ['no plan, coming from the settings', '/paywall/payment?back=settings', '/paywall/plans?back=settings'],
  ])('sends an address with %s back to the plans', async (_, route, landsOn) => {
    const { location } = renderPayment(route)
    await waitFor(() => expect(location()).toBe(landsOn))
    expect(loadStripe).not.toHaveBeenCalled()
  })

  it('waits for the billing before it shows a form that could charge', async () => {
    let arrive: (reply: Reply) => void = () => {}
    renderPayment('/paywall/payment?plan=Yearly', { billingAnswer: () => new Promise((resolve) => (arrive = resolve)) })
    expect(await screen.findByText('Checking your plan…')).toBeInTheDocument()
    expect(screen.queryByTestId('payment-submit')).not.toBeInTheDocument()
    expect(loadStripe).not.toHaveBeenCalled()
    arrive(fail('No.', 500))
    expect(await screen.findByTestId('payment-submit')).toBeInTheDocument()
  })

  it('shows the owner the card form for the plan in the address', async () => {
    const { user, server, location } = renderPayment('/paywall/payment?plan=Monthly')
    expect(await screen.findByTestId('payment-submit')).toHaveTextContent('Pay $6')
    expect(screen.getByTestId('screen-title')).toHaveTextContent('You picked the monthly plan.')
    expect(screen.getByTestId('ways-out')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('payment-submit')).toBeEnabled())
    await user.click(screen.getByTestId('payment-submit'))
    await waitFor(() => expect(location()).toBe('/paywall/success'))
    expect(server.calls(TOKEN_ROUTE)[0].body).toEqual({ token: 'tok_test_1', plan: 'Monthly' })
  })

  it('carries the way back to the settings on to the thank-you screen', async () => {
    const { user, location } = renderPayment('/paywall/payment?plan=Yearly&back=settings', { billing: { status: 'Trial' } })
    await waitFor(() => expect(screen.getByTestId('payment-submit')).toBeEnabled())
    // Nothing is due in a trial, so the form does not show the door.
    expect(screen.queryByTestId('ways-out')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('payment-submit'))
    await waitFor(() => expect(location()).toBe('/paywall/success?back=settings'))
  })

  it('tells a member that only the owner can pay, and shows no form', async () => {
    renderPayment('/paywall/payment?plan=Yearly', { me: MEMBER_ME, billing: { status: 'Expired' } })
    expect(await screen.findByTestId('owner-only')).toHaveTextContent('Only the owner of Hilltop Bakery can choose a plan and pay for it.')
    expect(screen.queryByTestId('payment-submit')).not.toBeInTheDocument()
    expect(screen.queryByTestId('card-fields')).not.toBeInTheDocument()
    expect(loadStripe).not.toHaveBeenCalled()
    expect(screen.getByTestId('paywall-sign-out')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Plans/ })).toHaveAttribute('href', '/paywall/plans?plan=Yearly')
  })

  it('takes a new card for the plan that runs, not for the one in the address', async () => {
    const { user, server, location } = renderPayment('/paywall/payment?plan=Monthly', { billing: { status: 'Delinquent', ...STRIPE_PLAN } })
    expect(await screen.findByTestId('payment-submit')).toHaveTextContent('Save this card')
    expect(screen.getByTestId('screen-title')).toHaveTextContent('A new card for your plan.')
    expect(screen.getByTestId('plan-hero')).toHaveTextContent('Your Yearly plan, $60 a year, carries on with it.')
    expect(screen.queryByTestId('payment-other-plan')).not.toBeInTheDocument()
    expect(screen.getByTestId('ways-out')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('payment-submit')).toBeEnabled())
    await user.click(screen.getByTestId('payment-submit'))
    await waitFor(() => expect(location()).toBe('/paywall/success'))
    expect(server.calls(TOKEN_ROUTE)[0].body).toEqual({ token: 'tok_test_1', plan: 'Yearly' })
  })

  it('lets the owner of a paid plan replace its card from the settings', async () => {
    renderPayment('/paywall/payment?plan=Yearly&back=settings', { billing: { status: 'Active', ...STRIPE_PLAN } })
    expect(await screen.findByTestId('payment-submit')).toHaveTextContent('Save this card')
    expect(screen.queryByTestId('ways-out')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Settings/ })).toHaveAttribute('href', '/settings/billing')
  })

  it('takes no card from a business that the App Store bills', async () => {
    renderPayment('/paywall/payment?plan=Yearly', { billing: { status: 'Active', payment_processor: 'Apple In-App', subscription: 'Yearly' } })
    expect(await screen.findByTestId('payment-paid')).toHaveTextContent('This business is already paid for through the App Store. A card here would pay for it a second time.')
    expect(screen.queryByTestId('payment-submit')).not.toBeInTheDocument()
    expect(loadStripe).not.toHaveBeenCalled()
    expect(screen.getByTestId('payment-home')).toHaveAttribute('href', '/')
    expect(screen.getByTestId('payment-home')).toHaveTextContent('Back to Skyclerk')
  })

  it('takes no card from a business that is paid for with no plan at Stripe, and leads back to the settings', async () => {
    renderPayment('/paywall/payment?plan=Monthly&back=settings', { billing: { status: 'Active', payment_processor: 'None' } })
    expect(await screen.findByTestId('payment-paid')).toHaveTextContent('This business is already paid for. A card here')
    expect(screen.getByTestId('payment-home')).toHaveAttribute('href', '/settings/billing')
    expect(screen.getByTestId('payment-home')).toHaveTextContent('Back to settings')
    expect(screen.queryByTestId('payment-submit')).not.toBeInTheDocument()
  })

  it('still shows the form when the billing cannot be read, since the server decides in the end', async () => {
    renderPayment('/paywall/payment?plan=Yearly', { billingAnswer: fail('No.', 500) })
    expect(await screen.findByTestId('payment-submit')).toHaveTextContent('Pay $60')
    expect(screen.getByTestId('ways-out')).toBeInTheDocument()
  })
})
