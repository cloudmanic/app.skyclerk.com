//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { track } from '../lib/analytics'
import { signInForTest } from '../test/render'
import { fail, json, mockServer, NO_CONTENT } from '../test/server'
import { changeSubscription, getBilling, getBillingHistory, saveStripeToken, useBilling, useBillingHistory } from './billing'
import { renderApiHook } from './testing'
import type { SubscriptionCharge } from './types'

vi.mock('../lib/analytics', () => ({ identify: vi.fn(), resetAnalytics: vi.fn(), track: vi.fn() }))

/** Billing as the server sends it for a paying business. */
const PAYING = {
  id: 3,
  subscription: 'Monthly',
  status: 'Active',
  payment_processor: 'Stripe',
  trial_expire: '2026-02-01T00:00:00Z',
  card_brand: 'Visa',
  card_last_4: '4242',
  card_exp_month: 4,
  card_exp_year: 2028,
  current_period_start: '2026-12-01T00:00:00Z',
  current_period_end: '2027-01-01T00:00:00Z',
}

/** Billing as the server sends it during the free trial: the times it has no value for are year 1. */
const TRIAL = {
  ...PAYING,
  subscription: 'Yearly',
  status: 'Trial',
  payment_processor: 'None',
  trial_expire: '2027-01-10T00:00:00Z',
  card_brand: '',
  card_last_4: '',
  card_exp_month: 0,
  card_exp_year: 0,
  current_period_start: '0001-01-01T00:00:00Z',
  current_period_end: '0001-01-01T00:00:00Z',
}

beforeEach(() => {
  vi.mocked(track).mockClear()
  signInForTest()
})

describe('getBilling', () => {
  it('gets how the business pays', async () => {
    const server = mockServer({ 'GET /api/v3/1/account/billing': json(PAYING) })
    expect(await getBilling()).toEqual(PAYING)
    expect(server.requests).toHaveLength(1)
  })

  it('reads the times the server has no value for as null', async () => {
    mockServer({ 'GET /api/v3/1/account/billing': json(TRIAL) })
    const billing = await getBilling()
    expect(billing.current_period_start).toBeNull()
    expect(billing.current_period_end).toBeNull()
    expect(billing.trial_expire).toBe('2027-01-10T00:00:00Z')
    expect(billing).toMatchObject({ status: 'Trial', payment_processor: 'None', subscription: 'Yearly' })
  })

  it('throws what the server said', async () => {
    mockServer({ 'GET /api/v3/1/account/billing': fail('Billing profile not found.') })
    await expect(getBilling()).rejects.toMatchObject({ status: 400, message: 'Billing profile not found.' })
  })
})

describe('getBillingHistory', () => {
  it('gets the past charges as the server orders them', async () => {
    const history: SubscriptionCharge[] = [
      { date: '2026-01-02T00:00:00Z', amount: 0, transaction: 'Free Trial', payment_method: '', invoice_url: '' },
      { date: '2026-12-01T00:00:00Z', amount: 6, transaction: 'in_1ABC', payment_method: 'Visa 4242', invoice_url: 'https://pay.stripe.test/invoice/1' },
    ]
    const server = mockServer({ 'GET /api/v3/1/account/billing-history': json(history) })
    expect(await getBillingHistory()).toEqual(history)
    expect(server.requests).toHaveLength(1)
  })

  it('reads an empty answer as no charges', async () => {
    mockServer({ 'GET /api/v3/1/account/billing-history': json(null) })
    expect(await getBillingHistory()).toEqual([])
  })
})

describe('saveStripeToken', () => {
  it('posts the token with the plan and records it', async () => {
    const server = mockServer({ 'POST /api/v3/1/account/stripe-token': NO_CONTENT })
    await expect(saveStripeToken('tok_visa', 'Yearly')).resolves.toBeUndefined()
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].body).toEqual({ token: 'tok_visa', plan: 'Yearly' })
    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenCalledWith('account-stripe-token')
  })

  it('throws the bank\'s own reason for refusing a card and records nothing', async () => {
    mockServer({ 'POST /api/v3/1/account/stripe-token': fail('Your card was declined.') })
    await expect(saveStripeToken('tok_declined', 'Monthly')).rejects.toMatchObject({ status: 400, message: 'Your card was declined.' })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('changeSubscription', () => {
  it('puts the new plan and records it', async () => {
    const server = mockServer({ 'PUT /api/v3/1/account/subscription': NO_CONTENT })
    await expect(changeSubscription('Monthly')).resolves.toBeUndefined()
    expect(server.requests[0].body).toEqual({ plan: 'Monthly' })
    expect(track).toHaveBeenCalledWith('account-subscription-change')
  })

  it('throws what the server said and records nothing', async () => {
    mockServer({ 'PUT /api/v3/1/account/subscription': fail('Must be the account owner to do this action.') })
    await expect(changeSubscription('Yearly')).rejects.toMatchObject({ message: 'Must be the account owner to do this action.' })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('the billing hooks', () => {
  it('load under "billing" keys', async () => {
    mockServer({ 'GET /api/v3/1/account/billing': json(TRIAL), 'GET /api/v3/1/account/billing-history': json(null) })
    const { result, client } = renderApiHook(() => ({ billing: useBilling(), history: useBillingHistory() }))
    await waitFor(() => expect(result.current.billing.data?.status).toBe('Trial'))
    await waitFor(() => expect(result.current.history.data).toEqual([]))
    expect(client.getQueryData(['account', 1, 'billing', 'details'])).toBeDefined()
    expect(client.getQueryData(['account', 1, 'billing', 'history'])).toEqual([])
  })
})
