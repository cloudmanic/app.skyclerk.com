//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Billing, Me, SubscriptionCharge } from '../../api/types'
import { renderScreen, TEST_ME } from '../../test/render'
import { fail, json, mockServer, NO_CONTENT, type Handler } from '../../test/server'
import { BillingScreen } from './BillingScreen'
import { at, JANE, makeBilling, ME_MEMBER, meRoute, SAM, STRIPE_ACTIVE } from './testData'

const BILLING = `GET ${at('/account/billing')}`
const HISTORY = `GET ${at('/account/billing-history')}`
const CHANGE = `PUT ${at('/account/subscription')}`
const DAY = 86_400_000

/** Draws the billing screen for a subscription once it has loaded. */
async function renderBilling(billing: Partial<Billing> = {}, routes: Record<string, Handler> = {}, me: Me = TEST_ME) {
  const server = mockServer({ ...meRoute(me), [BILLING]: json(makeBilling(billing)), [HISTORY]: json([]), ...routes })
  const rendered = renderScreen(<BillingScreen />, { route: '/settings/billing' })
  await waitFor(() => expect(screen.queryByText('Loading your subscription…')).not.toBeInTheDocument())
  return { server, ...rendered }
}

/** A moment some days from now, as the server writes it. */
function inDays(days: number): string {
  return new Date(Date.now() + days * DAY).toISOString()
}

describe('BillingScreen for a member', () => {
  it('says the owner looks after it, names the owner and asks for no billing data', async () => {
    const server = mockServer({ ...meRoute(ME_MEMBER), [`GET ${at('/users')}`]: json([JANE, SAM]) })
    renderScreen(<BillingScreen />, { route: '/settings/billing' })
    expect(await screen.findByText('For the owner only')).toBeInTheDocument()
    expect(await screen.findByTestId('owner-name')).toHaveTextContent('The owner is Sam Ortiz.')
    expect(server.calls(BILLING)).toHaveLength(0)
    expect(server.calls(HISTORY)).toHaveLength(0)
    expect(screen.queryByTestId('subscribe')).not.toBeInTheDocument()
  })
})

describe('BillingScreen in a trial', () => {
  it('says how many days are left and sends the owner to the plans', async () => {
    await renderBilling({ trial_expire: inDays(10.5) })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Your free trial is on.')
    expect(screen.getByTestId('trial-left')).toHaveTextContent('10 days left')
    expect(screen.getByTestId('trial-left')).toHaveTextContent(/Free until .+\. No card needed until then\./)
    expect(screen.getByTestId('subscribe')).toHaveTextContent('Subscribe')
    expect(screen.getByTestId('subscribe')).toHaveAttribute('href', '/paywall/plans?back=settings')
    expect(screen.getByText('$6.00 a month')).toBeInTheDocument()
    expect(screen.getByText('$60.00 a year')).toBeInTheDocument()
    expect(screen.queryByTestId('update-card')).not.toBeInTheDocument()
    expect(screen.queryByTestId('switch-plan')).not.toBeInTheDocument()
    expect(await screen.findByTestId('history-empty')).toHaveTextContent('No payments yet.')
  })

  it('says so on the last day', async () => {
    await renderBilling({ trial_expire: inDays(0.2) })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Your trial ends today.')
    expect(screen.getByTestId('trial-left')).toHaveTextContent('Trial ends today')
  })

  it('offers the plans when the trial is over', async () => {
    await renderBilling({ status: 'Expired', trial_expire: inDays(-3) })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Your free trial has ended.')
    expect(screen.getByTestId('billing-trouble')).toHaveTextContent('Your books are safe. Pick a plan to open them again.')
    expect(screen.getByTestId('subscribe')).toHaveTextContent('Pick a plan')
    expect(screen.queryByTestId('trial-left')).not.toBeInTheDocument()
  })
})

describe('BillingScreen for a subscription through Apple', () => {
  it('says where to manage it and offers no plan and no card form', async () => {
    await renderBilling({ status: 'Active', payment_processor: 'Apple In-App', subscription: 'Yearly' })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('You’re on the Yearly plan.')
    expect(screen.getByTestId('apple-note')).toHaveTextContent('Apple bills you. Change or cancel the subscription in the Settings of your iPhone')
    expect(screen.getByText('Yearly, $60.00 a year')).toBeInTheDocument()
    for (const id of ['subscribe', 'update-card', 'switch-plan']) expect(screen.queryByTestId(id)).not.toBeInTheDocument()
  })

  it('points at the Apple account when a payment failed', async () => {
    await renderBilling({ status: 'Delinquent', payment_processor: 'Apple In-App' })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Apple could not take the payment.')
    expect(screen.getByTestId('billing-trouble')).toHaveTextContent('Check the payment method of your Apple account.')
    for (const id of ['subscribe', 'update-card']) expect(screen.queryByTestId(id)).not.toBeInTheDocument()
  })
})

describe('BillingScreen for a subscription paid by card', () => {
  it('shows the plan, the next bill and the card, with the way to change each', async () => {
    await renderBilling(STRIPE_ACTIVE)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('You’re on the Monthly plan.')
    expect(screen.getByText('Monthly, $6.00 a month')).toBeInTheDocument()
    expect(screen.getByText('Jan 9, 2027')).toBeInTheDocument()
    expect(screen.getByText('Visa ending in 4242, expires 08/2029')).toBeInTheDocument()
    expect(screen.getByTestId('update-card')).toHaveAttribute('href', '/paywall/payment?plan=Monthly&back=settings')
    expect(screen.getByTestId('switch-plan')).toHaveTextContent('Switch to Yearly, $60.00 a year')
    expect(screen.queryByTestId('subscribe')).not.toBeInTheDocument()
    expect(screen.queryByText('The plans')).not.toBeInTheDocument()
  })

  it('switches the plan only after a yes that states the price', async () => {
    const { server, user } = await renderBilling(STRIPE_ACTIVE, { [CHANGE]: NO_CONTENT })
    await user.click(screen.getByTestId('switch-plan'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Switch to the Yearly plan?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('You will pay $60.00 a year in place of $6.00 a month. Your card on file is charged.')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(server.calls(CHANGE)).toHaveLength(0)

    server.on({ [BILLING]: json(makeBilling({ ...STRIPE_ACTIVE, subscription: 'Yearly' })) })
    await user.click(screen.getByTestId('switch-plan'))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByTestId('toast')).toHaveTextContent('You’re on the Yearly plan.')
    expect(server.calls(CHANGE)[0].body).toEqual({ plan: 'Yearly' })
    await waitFor(() => expect(screen.getByTestId('switch-plan')).toHaveTextContent('Switch to Monthly, $6.00 a month'))
    expect(screen.getByTestId('update-card')).toHaveAttribute('href', '/paywall/payment?plan=Yearly&back=settings')
  })

  it('explains a switch the server refuses and keeps the plan', async () => {
    const { user } = await renderBilling(STRIPE_ACTIVE, { [CHANGE]: fail('Your card was declined.') })
    await user.click(screen.getByTestId('switch-plan'))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByText('Your card was declined.')).toBeInTheDocument()
    expect(screen.getByText('Monthly, $6.00 a month')).toBeInTheDocument()
    expect(screen.queryByTestId('toast')).not.toBeInTheDocument()
  })

  it('asks for a new card when a payment failed, and offers no switch', async () => {
    await renderBilling({ ...STRIPE_ACTIVE, status: 'Delinquent', subscription: 'Yearly' })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Your last payment did not go through.')
    expect(screen.getByTestId('update-card')).toHaveAttribute('href', '/paywall/payment?plan=Yearly&back=settings')
    expect(screen.queryByTestId('switch-plan')).not.toBeInTheDocument()
    expect(screen.queryByText('Jan 9, 2027')).not.toBeInTheDocument()
  })

  it('offers the plans again when the subscription has ended', async () => {
    await renderBilling({ ...STRIPE_ACTIVE, status: 'Expired' })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Your subscription has ended.')
    expect(screen.getByTestId('subscribe')).toHaveAttribute('href', '/paywall/plans?back=settings')
    expect(screen.queryByTestId('update-card')).not.toBeInTheDocument()
  })

  it('says so when no card is known, and offers no switch for a plan it does not know', async () => {
    await renderBilling({ ...STRIPE_ACTIVE, subscription: 'Lifetime', card_brand: '', card_last_4: '', card_exp_month: 0, card_exp_year: 0 })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Your plan is active.')
    expect(screen.getByText('Lifetime')).toBeInTheDocument()
    expect(screen.getByText('No card on file')).toBeInTheDocument()
    expect(screen.queryByTestId('switch-plan')).not.toBeInTheDocument()
    expect(screen.getByTestId('update-card')).toHaveAttribute('href', '/paywall/payment?plan=Monthly&back=settings')
  })
})

describe('BillingScreen when the server fails', () => {
  it('offers a retry when the subscription does not load', async () => {
    const server = mockServer({ ...meRoute(), [BILLING]: { status: 500 }, [HISTORY]: json([]) })
    const { user } = renderScreen(<BillingScreen />, { route: '/settings/billing' })
    expect(screen.getByText('Loading your subscription…')).toBeInTheDocument()
    const retry = await screen.findByRole('button', { name: 'Try again' })
    expect(screen.queryByTestId('subscribe')).not.toBeInTheDocument()
    server.on({ [BILLING]: json(makeBilling(STRIPE_ACTIVE)) })
    await user.click(retry)
    expect(await screen.findByText('Monthly, $6.00 a month')).toBeInTheDocument()
  })

  it('keeps the subscription on screen when only the payments do not load', async () => {
    const { server, user } = await renderBilling(STRIPE_ACTIVE, { [HISTORY]: fail('No.', 500) })
    const failed = await screen.findByTestId('history-error')
    expect(failed).toHaveTextContent('We could not load your payments.')
    expect(screen.getByText('Monthly, $6.00 a month')).toBeInTheDocument()
    server.on({ [HISTORY]: json([]) })
    await user.click(within(failed).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('history-empty')).toBeInTheDocument()
  })
})

describe('BillingScreen payments', () => {
  const charges: SubscriptionCharge[] = [
    { date: '2026-10-09T12:00:00Z', amount: 0, transaction: 'in_1', payment_method: '', invoice_url: '' },
    { date: '2026-12-09T12:00:00Z', amount: 6, transaction: 'in_3', payment_method: 'Visa ending in 4242', invoice_url: 'https://pay.example/in_3' },
    { date: '2026-11-09T12:00:00Z', amount: 60, transaction: 'in_2', payment_method: 'Visa ending in 4242', invoice_url: '' },
  ]

  it('lists them newest first with the amount in dollars and a receipt where there is one', async () => {
    await renderBilling(STRIPE_ACTIVE, { [HISTORY]: json(charges) })
    const first = await screen.findByText('Dec 9, 2026')
    const rows = [first, screen.getByText('Nov 9, 2026'), screen.getByText('Oct 9, 2026')]
    expect(rows[0].compareDocumentPosition(rows[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(rows[1].compareDocumentPosition(rows[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('$6.00')).toBeInTheDocument()
    expect(screen.getByText('$60.00')).toBeInTheDocument()
    expect(screen.getByText('Free')).toBeInTheDocument()
    expect(screen.getAllByText('Visa ending in 4242')).toHaveLength(2)
    const receipts = screen.getAllByRole('link', { name: /Receipt/ })
    expect(receipts).toHaveLength(1)
    expect(receipts[0]).toHaveAttribute('href', 'https://pay.example/in_3')
    expect(receipts[0]).toHaveAttribute('target', '_blank')
  })
})
