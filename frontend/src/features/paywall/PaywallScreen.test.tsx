//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderScreen, TEST_ACCOUNT } from '../../test/render'
import { fail, type Reply } from '../../test/server'
import { PaywallScreen } from './PaywallScreen'
import { MEMBER_ME, meWith, OTHER_ACCOUNT, paywallServer, STRIPE_PLAN } from './testing'

/** Draws the wall for a business in some state. */
function renderWall(options: Parameters<typeof paywallServer>[0] = {}) {
  const server = paywallServer(options)
  return { ...renderScreen(<PaywallScreen />, { route: '/paywall' }), server }
}

describe('PaywallScreen', () => {
  it('waits for the billing before it says anything about it', async () => {
    let arrive: (reply: Reply) => void = () => {}
    renderWall({ billingAnswer: () => new Promise((resolve) => (arrive = resolve)) })
    expect(await screen.findByText('Checking your plan…')).toBeInTheDocument()
    expect(screen.queryByTestId('paywall-plans')).not.toBeInTheDocument()
    // Someone who waits can still leave.
    expect(screen.getByTestId('paywall-sign-out')).toBeInTheDocument()
    arrive(fail('No.', 500))
    expect(await screen.findByTestId('paywall-plans')).toBeInTheDocument()
  })

  it('tells the owner of a business whose trial ended to choose a plan', async () => {
    renderWall({ billing: { status: 'Expired' } })
    expect(await screen.findByTestId('paywall-detail')).toHaveTextContent('Your free trial is over. We hope you’ve enjoyed using Skyclerk for free!')
    expect(screen.getByTestId('screen-title')).toHaveTextContent('It’s time to choose a plan.')
    expect(screen.getByRole('heading', { name: 'Has Skyclerk changed the way you do bookkeeping?' })).toBeInTheDocument()
    expect(screen.getByTestId('paywall-plans')).toHaveAttribute('href', '/paywall/plans')
    expect(screen.getByTestId('paywall-plans')).toHaveTextContent('Choose a plan')
    expect(screen.queryByTestId('paywall-card')).not.toBeInTheDocument()
    expect(screen.queryByTestId('owner-only')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'What you get' })).toBeInTheDocument()
    expect(screen.getByTestId('ways-out')).toBeInTheDocument()
    expect(screen.getByTestId('paywall-close-account')).toBeInTheDocument()
  })

  it('says a payment failed, in other words than for a trial that ended', async () => {
    renderWall({ billing: { status: 'Delinquent', ...STRIPE_PLAN } })
    expect(await screen.findByTestId('paywall-detail')).toHaveTextContent('We could not charge the card for this business.')
    expect(screen.getByTestId('screen-title')).toHaveTextContent('Your payment did not go through.')
    expect(screen.getByRole('heading', { name: 'Your books are safe.' })).toBeInTheDocument()
    expect(screen.queryByText(/free trial/)).not.toBeInTheDocument()
  })

  it('takes the owner of a running plan with a failed payment straight to the card form', async () => {
    renderWall({ billing: { status: 'Delinquent', ...STRIPE_PLAN } })
    const card = await screen.findByTestId('paywall-card')
    expect(card).toHaveAttribute('href', '/paywall/payment?plan=Yearly')
    expect(card).toHaveTextContent('Update my card')
    expect(screen.queryByTestId('paywall-plans')).not.toBeInTheDocument()
  })

  it('lets a failed payment with no running plan choose a plan', async () => {
    renderWall({ billing: { status: 'Delinquent' } })
    expect(await screen.findByTestId('paywall-plans')).toHaveAttribute('href', '/paywall/plans')
    expect(screen.queryByTestId('paywall-card')).not.toBeInTheDocument()
  })

  it('tells a member that only the owner of the business can pay', async () => {
    renderWall({ me: MEMBER_ME, billing: { status: 'Expired' } })
    expect(await screen.findByTestId('owner-only')).toHaveTextContent('Only the owner of Hilltop Bakery can choose a plan and pay for it.')
    // The plans are worth a look, but nothing here promises a member they can pay.
    expect(screen.getByTestId('paywall-plans')).toHaveTextContent('See the plans')
    expect(screen.queryByTestId('paywall-card')).not.toBeInTheDocument()
    expect(screen.getByTestId('paywall-sign-out')).toBeInTheDocument()
    expect(screen.queryByTestId('paywall-close-account')).not.toBeInTheDocument()
  })

  it('does not send a member to the card form when a payment failed', async () => {
    renderWall({ me: MEMBER_ME, billing: { status: 'Delinquent', ...STRIPE_PLAN } })
    expect(await screen.findByTestId('owner-only')).toBeInTheDocument()
    expect(screen.queryByTestId('paywall-card')).not.toBeInTheDocument()
    // A member is told what happened, and is not asked for a card they cannot enter.
    expect(screen.getByTestId('paywall-detail')).toHaveTextContent('We could not charge the card for this business.')
    expect(screen.getByTestId('paywall-detail')).not.toHaveTextContent('Enter a card')
  })

  it('lets someone with another business switch to it', async () => {
    renderWall({ me: meWith([TEST_ACCOUNT, OTHER_ACCOUNT]), billing: { status: 'Expired' } })
    expect(await screen.findByTestId('paywall-switch')).toBeInTheDocument()
  })

  it('shows a business in its trial the way back, and the plans', async () => {
    renderWall({ billing: { status: 'Trial' } })
    expect(await screen.findByTestId('paywall-fine')).toHaveTextContent('Hilltop Bakery is open.')
    expect(screen.getByTestId('paywall-home')).toHaveAttribute('href', '/')
    expect(screen.getByTestId('paywall-home')).toHaveTextContent('Back to Skyclerk')
    expect(screen.getByTestId('paywall-plans')).toHaveAttribute('href', '/paywall/plans')
    expect(screen.queryByTestId('ways-out')).not.toBeInTheDocument()
  })

  it('shows a member of a business in its trial only the way back', async () => {
    renderWall({ me: MEMBER_ME, billing: { status: 'Trial' } })
    expect(await screen.findByTestId('paywall-home')).toBeInTheDocument()
    expect(screen.queryByTestId('paywall-plans')).not.toBeInTheDocument()
  })

  it('shows a business that is paid for the way back, and nothing to buy', async () => {
    renderWall({ billing: { status: 'Active', ...STRIPE_PLAN } })
    expect(await screen.findByTestId('paywall-fine')).toHaveTextContent('Nothing is due')
    expect(screen.getByTestId('screen-title')).toHaveTextContent('You’re all paid up.')
    expect(screen.getByTestId('paywall-home')).toHaveAttribute('href', '/')
    expect(screen.queryByTestId('paywall-plans')).not.toBeInTheDocument()
    expect(screen.queryByTestId('paywall-card')).not.toBeInTheDocument()
  })

  it('claims nothing about the trial or a payment when the billing cannot be read', async () => {
    renderWall({ billingAnswer: fail('Account not found (001).', 500) })
    expect(await screen.findByTestId('paywall-plans')).toHaveAttribute('href', '/paywall/plans')
    expect(screen.getByTestId('screen-title')).toHaveTextContent('One price, everything included.')
    expect(screen.queryByText(/free trial is over/)).not.toBeInTheDocument()
    expect(screen.queryByText(/could not charge/)).not.toBeInTheDocument()
    expect(screen.getByTestId('ways-out')).toBeInTheDocument()
  })
})
