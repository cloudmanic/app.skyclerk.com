//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { fail } from '../../test/server'
import { PlansScreen } from './PlansScreen'
import { BILLING_ROUTE, MEMBER_ME, paywallServer, STRIPE_PLAN } from './testing'

/** Draws the plans at an address, for a business in some state, and waits for its billing. */
async function renderPlans(route = '/paywall/plans', options: Parameters<typeof paywallServer>[0] = { billing: { status: 'Expired' } }) {
  const server = paywallServer(options)
  const view = renderScreen(<PlansScreen />, { route })
  await screen.findByTestId('plan-Yearly')
  await waitFor(() => expect(server.calls(BILLING_ROUTE).length).toBeGreaterThan(0))
  return { ...view, server }
}

describe('PlansScreen', () => {
  it('offers both plans with the yearly one chosen', async () => {
    await renderPlans()
    expect(screen.getByRole('radiogroup', { name: 'Choose a plan' })).toBeInTheDocument()
    expect(screen.getByTestId('plan-Yearly')).toBeChecked()
    expect(screen.getByTestId('plan-Monthly')).not.toBeChecked()
    expect(screen.getByTestId('plan-hero')).toHaveTextContent('A year · save 16%')
    expect(screen.getByRole('img', { name: '$60' })).toBeInTheDocument()
    expect(screen.getByTestId('plans-terms')).toHaveTextContent('$60 a year, charged to your card in US dollars. It renews every year until you cancel.')
    const go = await screen.findByTestId('plans-continue')
    expect(go).toHaveTextContent('Choose Yearly')
    expect(go).toHaveAttribute('href', '/paywall/payment?plan=Yearly')
  })

  it('chooses the other plan and keeps the choice in the address', async () => {
    const { user, location } = await renderPlans()
    await user.click(screen.getByTestId('plan-Monthly'))
    expect(screen.getByTestId('plan-Monthly')).toBeChecked()
    expect(screen.getByTestId('plan-Yearly')).not.toBeChecked()
    expect(location()).toBe('/paywall/plans?plan=Monthly')
    expect(screen.getByRole('img', { name: '$6' })).toBeInTheDocument()
    expect(screen.getByTestId('plans-terms')).toHaveTextContent('$6 a month, charged to your card in US dollars. It renews every month until you cancel.')
    expect(screen.getByTestId('plans-continue')).toHaveAttribute('href', '/paywall/payment?plan=Monthly')
    expect(screen.getByTestId('plans-continue')).toHaveTextContent('Choose Monthly')

    await user.click(screen.getByTestId('plan-Yearly'))
    expect(location()).toBe('/paywall/plans?plan=Yearly')
  })

  it('starts on the plan the address names', async () => {
    await renderPlans('/paywall/plans?plan=Monthly')
    expect(screen.getByTestId('plan-Monthly')).toBeChecked()
    expect(await screen.findByTestId('plans-continue')).toHaveAttribute('href', '/paywall/payment?plan=Monthly')
  })

  it('falls back to the yearly plan for a plan it does not know', async () => {
    await renderPlans('/paywall/plans?plan=Lifetime')
    expect(screen.getByTestId('plan-Yearly')).toBeChecked()
    expect(await screen.findByTestId('plans-continue')).toHaveAttribute('href', '/paywall/payment?plan=Yearly')
  })

  it('leads back to the wall, and holds on to where the person came from', async () => {
    await renderPlans()
    expect(screen.getByRole('link', { name: /Back/ })).toHaveAttribute('href', '/paywall')
  })

  it('carries the way back to the settings through every step', async () => {
    const { user, location } = await renderPlans('/paywall/plans?back=settings', { billing: { status: 'Trial' } })
    expect(screen.getByRole('link', { name: /Settings/ })).toHaveAttribute('href', '/settings/billing')
    expect(await screen.findByTestId('plans-continue')).toHaveAttribute('href', '/paywall/payment?plan=Yearly&back=settings')
    await user.click(screen.getByTestId('plan-Monthly'))
    expect(location()).toBe('/paywall/plans?back=settings&plan=Monthly')
    expect(screen.getByTestId('plans-continue')).toHaveAttribute('href', '/paywall/payment?plan=Monthly&back=settings')
  })

  it('shows what a plan includes and answers the usual questions', async () => {
    await renderPlans()
    expect(screen.getByRole('heading', { name: 'What you get' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Have questions? We have answers!' })).toBeInTheDocument()
    expect(screen.getByTestId('paywall-support')).toHaveAttribute('href', 'mailto:help@skyclerk.com')
  })

  it('lets a business that must pay sign out, but does not push one in its trial to the door', async () => {
    const expired = await renderPlans()
    expect(await screen.findByTestId('ways-out')).toBeInTheDocument()
    expired.unmount()
    await renderPlans('/paywall/plans', { billing: { status: 'Trial' } })
    await waitFor(() => expect(screen.queryByTestId('ways-out')).not.toBeInTheDocument())
  })

  it('tells a member that only the owner can pay, and offers no way on', async () => {
    await renderPlans('/paywall/plans', { me: MEMBER_ME, billing: { status: 'Expired' } })
    expect(await screen.findByTestId('owner-only')).toHaveTextContent('Only the owner of Hilltop Bakery can choose a plan and pay for it.')
    expect(screen.queryByTestId('plans-continue')).not.toBeInTheDocument()
    expect(screen.queryByTestId('plans-card')).not.toBeInTheDocument()
    // The prices are no secret, so a member can still look at both plans.
    expect(screen.getByTestId('plan-Monthly')).toBeInTheDocument()
  })

  it('sends a failed payment on a running plan to the card form for that plan, whatever is chosen', async () => {
    const { user } = await renderPlans('/paywall/plans?plan=Monthly', { billing: { status: 'Delinquent', ...STRIPE_PLAN } })
    const card = await screen.findByTestId('plans-card')
    expect(card).toHaveAttribute('href', '/paywall/payment?plan=Yearly')
    expect(card).toHaveTextContent('Update my card')
    expect(screen.getByTestId('plans-running')).toHaveTextContent('This business is on the Yearly plan, and it needs a card that works.')
    expect(screen.queryByTestId('plans-continue')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('plan-Monthly'))
    expect(screen.getByTestId('plans-card')).toHaveAttribute('href', '/paywall/payment?plan=Yearly')
  })

  it('sells nothing to a business that is paid for, and points at the billing settings', async () => {
    await renderPlans('/paywall/plans', { billing: { status: 'Active', ...STRIPE_PLAN } })
    expect(await screen.findByTestId('plans-paid')).toHaveTextContent('This business is on the Yearly plan.')
    expect(screen.getByRole('link', { name: /Billing settings/ })).toHaveAttribute('href', '/settings/billing')
    expect(screen.getByTestId('plans-home')).toHaveAttribute('href', '/')
    expect(screen.getByTestId('plans-home')).toHaveTextContent('Back to Skyclerk')
    expect(screen.queryByTestId('plans-continue')).not.toBeInTheDocument()
    expect(screen.queryByTestId('ways-out')).not.toBeInTheDocument()
  })

  it('names no plan for a business that is paid for some other way', async () => {
    await renderPlans('/paywall/plans?back=settings', { billing: { status: 'Active', payment_processor: 'Apple In-App' } })
    expect(await screen.findByTestId('plans-paid')).toHaveTextContent('This business is already paid for.')
    expect(screen.getByTestId('plans-home')).toHaveAttribute('href', '/settings/billing')
    expect(screen.getByTestId('plans-home')).toHaveTextContent('Back to settings')
  })

  it('still lets the owner choose when the billing cannot be read', async () => {
    await renderPlans('/paywall/plans', { billingAnswer: fail('No.', 500) })
    expect(await screen.findByTestId('plans-continue')).toHaveAttribute('href', '/paywall/payment?plan=Yearly')
    expect(screen.getByTestId('ways-out')).toBeInTheDocument()
  })
})
