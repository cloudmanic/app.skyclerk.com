//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { realTime } from '../../api/normalize'
import type { Billing } from '../../api/types'
import { parseMoment } from '../../lib/dates'
import { PLANS, type PlanName } from '../../lib/config'
import { DEFAULT_MONEY_FORMAT, formatMoney } from '../../lib/money'
import { plural } from '../../lib/text'

/** Where a subscription stands. */
export type BillingState = 'trial' | 'active' | 'pastDue' | 'ended' | 'unknown'

/** Who takes the payments. */
export type Processor = 'none' | 'stripe' | 'apple' | 'unknown'

/**
 * The one thing to do about a subscription: pick a plan, fix the card, look after it (card and plan) here,
 * or nothing, because Apple looks after it.
 */
export type BillingAction = 'plans' | 'card' | 'manage' | 'none'

/** A subscription in words: where it stands, what comes next and what can be done about it here. */
export interface BillingSummary {
  state: BillingState
  processor: Processor
  /** Whole days left in the trial. Zero outside a trial. */
  daysLeft: number
  /** The plan being paid for, or null when the server names none this app knows. */
  plan: PlanName | null
  /** The word beside "Billing" on the More screen. */
  shortStatus: string
  /** Where the subscription stands, as the headline of the Billing screen. */
  sentence: string
  /** The headline and the explanation of a subscription that needs attention, or null when all is well. */
  trouble: { title: string; text: string } | null
  action: BillingAction
  /** "Visa ending in 4242", or null when no card is known. */
  card: string | null
  /** When the trial ends, or null. */
  trialEnds: Date | null
  /** When the card is charged next, or null when nothing is due. */
  nextPayment: Date | null
}

const DAY = 86_400_000

/**
 * Writes a price in US dollars, which is what every plan is charged in whatever the books are kept in.
 */
export function dollars(amount: number): string {
  return formatMoney(amount, { format: DEFAULT_MONEY_FORMAT, sign: 'negative' })
}

/**
 * Returns the plan a name from the server stands for, or null for a name this app does not know.
 */
export function planOf(name: string | null | undefined): PlanName | null {
  return name === 'Monthly' || name === 'Yearly' ? name : null
}

/**
 * Returns the plan a subscriber can switch to.
 */
export function otherPlan(plan: PlanName): PlanName {
  return plan === 'Monthly' ? 'Yearly' : 'Monthly'
}

/**
 * Writes what a plan costs, as in "$6.00 a month".
 */
export function planPrice(plan: PlanName): string {
  return `${dollars(PLANS[plan].price)} a ${PLANS[plan].per}`
}

/**
 * Reads a time from the server. Its way of writing "never" and anything unreadable give null.
 */
function realMoment(value: string | null | undefined): Date | null {
  return parseMoment(realTime(value))
}

/**
 * Reads who takes the payments from the server's word for it.
 */
function processorOf(name: string | null | undefined): Processor {
  if (!name || name === 'None') return 'none'
  if (name === 'Stripe') return 'stripe'
  return name.startsWith('Apple') ? 'apple' : 'unknown'
}

/**
 * Reads where a subscription stands from the server's word for it.
 */
function stateOf(status: string | null | undefined): BillingState {
  if (status === 'Trial') return 'trial'
  if (status === 'Active') return 'active'
  if (status === 'Delinquent') return 'pastDue'
  return status === 'Expired' ? 'ended' : 'unknown'
}

/**
 * Explains a subscription that needs attention, or returns null when all is well.
 */
function troubleOf(state: BillingState, processor: Processor): BillingSummary['trouble'] {
  if (state === 'ended') {
    if (processor === 'none') return { title: 'Your free trial has ended', text: 'Your books are safe. Pick a plan to open them again.' }
    return { title: 'Your subscription has ended', text: 'Your books are safe. Pick a plan to go on.' }
  }
  if (state !== 'pastDue') return null
  if (processor === 'apple') return { title: 'Apple could not take the payment', text: 'Check the payment method of your Apple account. Your books are safe.' }
  if (processor === 'stripe') return { title: 'Your last payment did not go through', text: 'Check the card on file. Your books are safe.' }
  return { title: 'A payment is due', text: 'Your books are safe. Pick a plan to go on.' }
}

/**
 * Decides what can be done here. Someone who pays through the App Store is never sent to the card form,
 * which would charge them twice, unless that subscription is over.
 */
function actionOf(state: BillingState, processor: Processor): BillingAction {
  if (state === 'trial' || state === 'ended' || processor === 'none' || processor === 'unknown') return 'plans'
  if (processor === 'apple') return 'none'
  return state === 'pastDue' ? 'card' : 'manage'
}

/**
 * Reads a subscription on a given day.
 */
export function summarizeBilling(billing: Billing, now: Date = new Date()): BillingSummary {
  const state = stateOf(billing.status)
  const processor = processorOf(billing.payment_processor)
  const plan = planOf(billing.subscription)
  const trialEnds = state === 'trial' ? realMoment(billing.trial_expire) : null
  const daysLeft = trialEnds ? Math.max(0, Math.floor((trialEnds.getTime() - now.getTime()) / DAY)) : 0
  const trouble = troubleOf(state, processor)

  let shortStatus = ''
  if (state === 'trial') shortStatus = daysLeft === 0 ? 'Trial ends today' : `${plural(daysLeft, 'day')} left`
  else if (state === 'active') shortStatus = plan ?? 'Active'
  else if (state === 'pastDue') shortStatus = 'Payment due'
  else if (state === 'ended') shortStatus = 'Ended'

  let sentence = 'Billing'
  if (trouble) sentence = `${trouble.title}.`
  else if (state === 'trial') sentence = daysLeft === 0 ? 'Your trial ends today.' : 'Your free trial is on.'
  else if (state === 'active') sentence = plan ? `You’re on the ${plan} plan.` : 'Your plan is active.'

  return {
    state,
    processor,
    daysLeft,
    plan,
    shortStatus,
    sentence,
    trouble,
    action: actionOf(state, processor),
    card: billing.card_last_4 ? `${billing.card_brand || 'Card'} ending in ${billing.card_last_4}` : null,
    trialEnds,
    nextPayment: state === 'active' && processor === 'stripe' ? realMoment(billing.current_period_end) : null,
  }
}

/**
 * Says what closing the business means for the money, or returns null when nothing is being paid.
 */
export function closingNote(summary: BillingSummary, hasOtherAccounts: boolean): string | null {
  if (summary.state === 'trial' || summary.state === 'ended' || summary.processor === 'none') return null
  if (summary.processor === 'apple') return 'Apple bills your subscription, and closing the account does not cancel it. Cancel it on your iPhone first.'
  if (hasOtherAccounts) return 'If another account of yours is on the same subscription, that subscription goes on.'
  return 'You won’t be charged again.'
}
