//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { track } from '../lib/analytics'
import { api } from '../lib/api'
import type { PlanName } from '../lib/config'
import { orEmpty, realTime } from './normalize'
import { useAccountQuery, type ReadOptions } from './query'
import type { Billing, BillingInvoice } from './types'

/**
 * Gets how the open business pays. A date the server has no value for is null.
 */
export async function getBilling(): Promise<Billing> {
  const raw = await api.get<Billing>('/account/billing')
  return { ...raw, trial_expire: realTime(raw.trial_expire), current_period_start: realTime(raw.current_period_start), current_period_end: realTime(raw.current_period_end) }
}

/**
 * Gets the past charges: the free trial first, then the charges, newest first. The amounts are whole
 * units of money, because the server drops the cents. It can be slow.
 */
export async function getBillingHistory(): Promise<BillingInvoice[]> {
  return orEmpty(await api.get<BillingInvoice[] | null>('/account/billing-history'))
}

/**
 * Hands the server a card that Stripe has turned into a token. It replaces the card on file, and starts
 * the plan when there is none yet. It does not change a plan that is running: `changeSubscription` does.
 * Only the owner may. A card the bank refuses throws with the bank's own reason.
 */
export async function saveStripeToken(token: string, plan: PlanName): Promise<void> {
  await api.post('/account/stripe-token', { token, plan })
  track('account-stripe-token')
}

/**
 * Moves a running subscription to the other plan. Only the owner may.
 */
export async function changeSubscription(plan: PlanName): Promise<void> {
  await api.put('/account/subscription', { plan })
  track('account-subscription-change')
}

/**
 * How the open business pays.
 */
export function useBilling(options?: ReadOptions) {
  return useAccountQuery(['billing', 'details'], getBilling, options)
}

/**
 * The past charges.
 */
export function useBillingHistory(options?: ReadOptions) {
  return useAccountQuery(['billing', 'history'], getBillingHistory, options)
}
