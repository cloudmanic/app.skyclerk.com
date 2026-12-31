//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { Billing } from '../../api/types'
import { PLANS, type PlanName } from '../../lib/config'

/** The plans in the order they are offered: the better deal first. */
export const PLAN_ORDER: PlanName[] = ['Yearly', 'Monthly']

/** The plan that is chosen until the person picks one. */
export const DEFAULT_PLAN: PlanName = 'Yearly'

const DAY_MS = 86_400_000

/**
 * Reads a plan from the address. Anything but the two names the server knows is no plan at all, because
 * the server would quietly charge the monthly price for it.
 */
export function readPlan(value: string | null | undefined): PlanName | null {
  return value === 'Monthly' || value === 'Yearly' ? value : null
}

/**
 * Writes what a plan costs, as in "$60". Plans are charged in US dollars whatever currency the books are kept in.
 */
export function planPrice(plan: PlanName): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(PLANS[plan].price)
}

/**
 * Writes how often a plan is charged, as in "a year".
 */
export function planPeriod(plan: PlanName): string {
  return `a ${PLANS[plan].per}`
}

/**
 * Returns how many percent a year costs less than twelve months, never rounded up. Null when it is not cheaper.
 */
export function yearlySaving(): number | null {
  const twelveMonths = PLANS.Monthly.price * 12
  if (twelveMonths <= 0) return null
  const percent = Math.floor(((twelveMonths - PLANS.Yearly.price) / twelveMonths) * 100)
  return percent > 0 ? percent : null
}

/**
 * Says whether the person came from the billing settings, which is where Back must then return to.
 */
export function cameFromSettings(params: URLSearchParams): boolean {
  return params.get('back') === 'settings'
}

/**
 * Builds an address inside the paywall, carrying along where the person came from.
 */
function paywallPath(path: string, values: Record<string, string | null>, fromSettings: boolean): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(values)) if (value) params.set(key, value)
  if (fromSettings) params.set('back', 'settings')
  const query = params.toString()
  return query ? `${path}?${query}` : path
}

/** The address of the plans, with a plan already chosen when one is given. */
export function plansPath(fromSettings: boolean, plan: PlanName | null = null): string {
  return paywallPath('/paywall/plans', { plan }, fromSettings)
}

/** The address of the card form for a plan. */
export function paymentPath(plan: PlanName, fromSettings: boolean): string {
  return paywallPath('/paywall/payment', { plan }, fromSettings)
}

/** The address of the thank-you screen. */
export function successPath(fromSettings: boolean): string {
  return paywallPath('/paywall/success', {}, fromSettings)
}

/** Where a business stands with its payments. `unknown` is while it loads, or when the server could not say. */
export type Standing = 'trial' | 'active' | 'expired' | 'delinquent' | 'unknown'

/**
 * Reads where a business stands from its billing.
 */
export function standingOf(billing: Billing | null | undefined): Standing {
  switch (billing?.status) {
    case 'Trial':
      return 'trial'
    case 'Active':
      return 'active'
    case 'Expired':
      return 'expired'
    case 'Delinquent':
      return 'delinquent'
    default:
      return 'unknown'
  }
}

/**
 * Says whether the business may be used as it is, so the paywall has nothing to ask for.
 */
export function isInGoodStanding(standing: Standing): boolean {
  return standing === 'trial' || standing === 'active'
}

/**
 * Returns the plan of a subscription that is already running at Stripe, or null when there is none.
 * A new card does not change a running plan, so the card form must not promise another one.
 */
export function runningPlan(billing: Billing | null | undefined): PlanName | null {
  if (!billing || billing.payment_processor !== 'Stripe' || !billing.current_period_end) return null
  return readPlan(billing.subscription)
}

/** What the paywall can do for a business: let it choose a plan, take a new card for its plan, or nothing. */
export type PaywallStep = 'choose' | 'card' | 'none'

/**
 * Decides what the paywall offers. A business that is paid for needs nothing. One whose payment failed on
 * a plan that still runs needs a card that works, because its plan cannot be chosen again here.
 */
export function paywallStep(billing: Billing | null | undefined): PaywallStep {
  const standing = standingOf(billing)
  if (standing === 'active') return 'none'
  return standing === 'delinquent' && runningPlan(billing) ? 'card' : 'choose'
}

/**
 * Returns how many whole days of the free trial are left, the same count the billing screen shows. Zero when it is over or unknown.
 */
export function trialDaysLeft(billing: Billing | null | undefined, now: Date = new Date()): number {
  if (!billing?.trial_expire) return 0
  const ends = new Date(billing.trial_expire).getTime()
  if (!Number.isFinite(ends)) return 0
  return Math.max(0, Math.floor((ends - now.getTime()) / DAY_MS))
}

/** The words at the top of the paywall. */
export interface Pitch {
  headline: string
  /** What happened, for anyone who reads it. */
  fact: string
  /** What happened and what to do about it, for the person who can pay. */
  detail: string
}

/**
 * Picks the words for why the paywall is shown. A trial that ended and a payment that failed are different
 * things with different ways out, so each is said plainly.
 */
export function pitchFor(billing: Billing | null | undefined, now: Date = new Date()): Pitch {
  switch (standingOf(billing)) {
    case 'trial': {
      const days = trialDaysLeft(billing, now)
      const fact = days > 0 ? `Your free trial has ${days} ${days === 1 ? 'day' : 'days'} left.` : 'Your free trial is on.'
      return { headline: 'Keep the books going.', fact, detail: `${fact} Pick a plan and nothing changes.` }
    }
    case 'expired': {
      const fact = 'Your free trial is over.'
      return { headline: 'It’s time to choose a plan.', fact, detail: `${fact} We hope you’ve enjoyed using Skyclerk for free! Pick a plan and carry on where you left off.` }
    }
    case 'delinquent': {
      const fact = 'We could not charge the card for this business.'
      return { headline: 'Your payment did not go through.', fact, detail: `${fact} Enter a card that works and carry on where you left off.` }
    }
    case 'active': {
      const fact = 'This business has a plan and nothing is due.'
      return { headline: 'You’re all paid up.', fact, detail: `${fact} Thank you for using Skyclerk!` }
    }
    default: {
      const fact = 'Pick the plan that suits you.'
      return { headline: 'One price, everything included.', fact, detail: `${fact} You can cancel any time.` }
    }
  }
}
