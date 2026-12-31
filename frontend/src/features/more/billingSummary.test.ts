//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import type { Billing } from '../../api/types'
import { closingNote, dollars, otherPlan, planOf, planPrice, summarizeBilling } from './billingSummary'

const NOW = new Date('2026-12-29T12:00:00Z')
const NEVER = '0001-01-01T00:00:00Z'

/** Builds a billing record, a trial with no card unless told otherwise. */
function billing(over: Partial<Billing> = {}): Billing {
  return {
    id: 1,
    subscription: 'Monthly',
    status: 'Trial',
    payment_processor: 'None',
    trial_expire: '2027-01-05T12:00:00Z',
    card_brand: '',
    card_last_4: '',
    card_exp_month: 0,
    card_exp_year: 0,
    current_period_start: NEVER,
    current_period_end: NEVER,
    ...over,
  }
}

const STRIPE: Partial<Billing> = { status: 'Active', payment_processor: 'Stripe', card_brand: 'Visa', card_last_4: '4242', current_period_end: '2027-01-09T18:12:44Z' }

describe('prices and plans', () => {
  it('writes prices in US dollars', () => {
    expect(dollars(6)).toBe('$6.00')
    expect(dollars(-60)).toBe('−$60.00')
    expect(planPrice('Monthly')).toBe('$6.00 a month')
    expect(planPrice('Yearly')).toBe('$60.00 a year')
  })

  it('knows the two plans and the way between them', () => {
    expect(planOf('Monthly')).toBe('Monthly')
    expect(planOf('Yearly')).toBe('Yearly')
    expect(planOf('Monthy')).toBeNull()
    expect(planOf(undefined)).toBeNull()
    expect(otherPlan('Monthly')).toBe('Yearly')
    expect(otherPlan('Yearly')).toBe('Monthly')
  })
})

describe('summarizeBilling', () => {
  it('reads a running trial', () => {
    const summary = summarizeBilling(billing(), NOW)
    expect(summary).toMatchObject({ state: 'trial', processor: 'none', daysLeft: 7, shortStatus: '7 days left', sentence: 'Your free trial is on.', trouble: null, action: 'plans', card: null, nextPayment: null })
    expect(summary.trialEnds?.toISOString()).toBe('2027-01-05T12:00:00.000Z')
  })

  it('counts whole days and says "day" for one', () => {
    expect(summarizeBilling(billing({ trial_expire: '2026-12-31T11:59:00Z' }), NOW)).toMatchObject({ daysLeft: 1, shortStatus: '1 day left' })
  })

  it('says a trial ends today on its last day, and never counts below zero', () => {
    expect(summarizeBilling(billing({ trial_expire: '2026-12-29T20:00:00Z' }), NOW)).toMatchObject({ daysLeft: 0, shortStatus: 'Trial ends today', sentence: 'Your trial ends today.' })
    expect(summarizeBilling(billing({ trial_expire: '2026-12-20T20:00:00Z' }), NOW).daysLeft).toBe(0)
    expect(summarizeBilling(billing({ trial_expire: NEVER }), NOW)).toMatchObject({ daysLeft: 0, trialEnds: null })
  })

  it('reads a subscription paid by card', () => {
    const summary = summarizeBilling(billing(STRIPE), NOW)
    expect(summary).toMatchObject({ state: 'active', processor: 'stripe', plan: 'Monthly', shortStatus: 'Monthly', sentence: 'You’re on the Monthly plan.', trouble: null, action: 'manage', card: 'Visa ending in 4242' })
    expect(summary.nextPayment?.toISOString()).toBe('2027-01-09T18:12:44.000Z')
  })

  it('reads the yearly plan', () => {
    expect(summarizeBilling(billing({ ...STRIPE, subscription: 'Yearly' }), NOW)).toMatchObject({ plan: 'Yearly', shortStatus: 'Yearly', sentence: 'You’re on the Yearly plan.' })
  })

  it('copes with a card that has no brand, no card at all and no next date', () => {
    expect(summarizeBilling(billing({ ...STRIPE, card_brand: '' }), NOW).card).toBe('Card ending in 4242')
    expect(summarizeBilling(billing({ ...STRIPE, card_last_4: '' }), NOW).card).toBeNull()
    expect(summarizeBilling(billing({ ...STRIPE, current_period_end: NEVER }), NOW).nextPayment).toBeNull()
  })

  it('copes with a plan it does not know', () => {
    expect(summarizeBilling(billing({ ...STRIPE, subscription: 'Lifetime' }), NOW)).toMatchObject({ plan: null, shortStatus: 'Active', sentence: 'Your plan is active.' })
  })

  it('reads a subscription paid through the App Store, which is not changed here', () => {
    expect(summarizeBilling(billing({ status: 'Active', payment_processor: 'Apple In-App' }), NOW)).toMatchObject({ state: 'active', processor: 'apple', action: 'none', trouble: null, nextPayment: null })
    expect(summarizeBilling(billing({ status: 'Active', payment_processor: 'Apple' }), NOW).processor).toBe('apple')
  })

  it('sends an active account with nobody paying to the plans', () => {
    expect(summarizeBilling(billing({ status: 'Active', payment_processor: 'None' }), NOW)).toMatchObject({ state: 'active', action: 'plans', trouble: null })
  })

  it('explains a trial that ended', () => {
    expect(summarizeBilling(billing({ status: 'Expired' }), NOW)).toMatchObject({
      state: 'ended',
      shortStatus: 'Ended',
      sentence: 'Your free trial has ended.',
      trouble: { title: 'Your free trial has ended', text: 'Your books are safe. Pick a plan to open them again.' },
      action: 'plans',
    })
  })

  it('explains a subscription that ended, whoever took the payments', () => {
    for (const payment_processor of ['Stripe', 'Apple In-App', 'Paddle']) {
      expect(summarizeBilling(billing({ status: 'Expired', payment_processor }), NOW)).toMatchObject({ sentence: 'Your subscription has ended.', action: 'plans' })
    }
  })

  it('explains a missed payment by card and asks for the card', () => {
    expect(summarizeBilling(billing({ ...STRIPE, status: 'Delinquent' }), NOW)).toMatchObject({
      state: 'pastDue',
      shortStatus: 'Payment due',
      sentence: 'Your last payment did not go through.',
      action: 'card',
      nextPayment: null,
    })
  })

  it('explains a missed payment at Apple and one with nobody paying', () => {
    expect(summarizeBilling(billing({ status: 'Delinquent', payment_processor: 'Apple In-App' }), NOW)).toMatchObject({ sentence: 'Apple could not take the payment.', action: 'none' })
    expect(summarizeBilling(billing({ status: 'Delinquent' }), NOW)).toMatchObject({ sentence: 'A payment is due.', action: 'plans' })
  })

  it('reads a status it does not know as plain billing', () => {
    expect(summarizeBilling(billing({ status: 'Paused', payment_processor: 'Paddle' }), NOW)).toMatchObject({ state: 'unknown', processor: 'unknown', shortStatus: '', sentence: 'Billing', action: 'plans' })
  })
})

describe('closingNote', () => {
  it('says nothing when nothing is being paid', () => {
    expect(closingNote(summarizeBilling(billing(), NOW), false)).toBeNull()
    expect(closingNote(summarizeBilling(billing({ status: 'Expired', payment_processor: 'Stripe' }), NOW), false)).toBeNull()
    expect(closingNote(summarizeBilling(billing({ status: 'Active' }), NOW), false)).toBeNull()
  })

  it('warns that Apple keeps billing', () => {
    expect(closingNote(summarizeBilling(billing({ status: 'Active', payment_processor: 'Apple In-App' }), NOW), false)).toMatch(/does not cancel it/)
  })

  it('says the card is not charged again, unless another account shares the subscription', () => {
    expect(closingNote(summarizeBilling(billing(STRIPE), NOW), false)).toBe('You won’t be charged again.')
    expect(closingNote(summarizeBilling(billing(STRIPE), NOW), true)).toMatch(/that subscription goes on/)
  })
})
