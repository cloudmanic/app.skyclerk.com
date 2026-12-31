//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import type { Billing } from '../../api/types'
import {
  cameFromSettings,
  DEFAULT_PLAN,
  isInGoodStanding,
  paymentPath,
  paywallStep,
  pitchFor,
  PLAN_ORDER,
  planPeriod,
  planPrice,
  plansPath,
  readPlan,
  runningPlan,
  standingOf,
  successPath,
  trialDaysLeft,
  yearlySaving,
} from './plans'

/** Billing as the API layer returns it, in one state. */
function billing(values: Partial<Billing> = {}): Billing {
  return {
    id: 3,
    subscription: 'Monthly',
    status: 'Trial',
    payment_processor: 'None',
    trial_expire: '2027-01-07T12:00:00Z',
    card_brand: '',
    card_last_4: '',
    card_exp_month: 0,
    card_exp_year: 0,
    current_period_start: null,
    current_period_end: null,
    ...values,
  }
}

describe('readPlan', () => {
  it('accepts only the two names the server knows', () => {
    expect(readPlan('Monthly')).toBe('Monthly')
    expect(readPlan('Yearly')).toBe('Yearly')
    expect(readPlan('yearly')).toBeNull()
    expect(readPlan('Weekly')).toBeNull()
    expect(readPlan('')).toBeNull()
    expect(readPlan(null)).toBeNull()
    expect(readPlan(undefined)).toBeNull()
  })
})

describe('prices', () => {
  it('writes the price and the period of each plan', () => {
    expect(planPrice('Monthly')).toBe('$6')
    expect(planPrice('Yearly')).toBe('$60')
    expect(planPeriod('Monthly')).toBe('a month')
    expect(planPeriod('Yearly')).toBe('a year')
  })

  it('works out what a year saves without rounding up', () => {
    expect(yearlySaving()).toBe(16)
  })

  it('offers the better deal first and by default', () => {
    expect(PLAN_ORDER).toEqual(['Yearly', 'Monthly'])
    expect(DEFAULT_PLAN).toBe('Yearly')
  })
})

describe('paths', () => {
  it('knows when the person came from the settings', () => {
    expect(cameFromSettings(new URLSearchParams('back=settings'))).toBe(true)
    expect(cameFromSettings(new URLSearchParams('back=elsewhere'))).toBe(false)
    expect(cameFromSettings(new URLSearchParams(''))).toBe(false)
  })

  it('builds the addresses of the paywall and carries the way back along', () => {
    expect(plansPath(false)).toBe('/paywall/plans')
    expect(plansPath(true)).toBe('/paywall/plans?back=settings')
    expect(plansPath(false, 'Monthly')).toBe('/paywall/plans?plan=Monthly')
    expect(plansPath(true, 'Yearly')).toBe('/paywall/plans?plan=Yearly&back=settings')
    expect(paymentPath('Yearly', false)).toBe('/paywall/payment?plan=Yearly')
    expect(paymentPath('Monthly', true)).toBe('/paywall/payment?plan=Monthly&back=settings')
    expect(successPath(false)).toBe('/paywall/success')
    expect(successPath(true)).toBe('/paywall/success?back=settings')
  })
})

describe('standingOf', () => {
  it('reads every status the server sends', () => {
    expect(standingOf(billing({ status: 'Trial' }))).toBe('trial')
    expect(standingOf(billing({ status: 'Active' }))).toBe('active')
    expect(standingOf(billing({ status: 'Expired' }))).toBe('expired')
    expect(standingOf(billing({ status: 'Delinquent' }))).toBe('delinquent')
  })

  it('does not guess at a status it does not know, or at no billing', () => {
    expect(standingOf(billing({ status: 'Paused' }))).toBe('unknown')
    expect(standingOf(undefined)).toBe('unknown')
    expect(standingOf(null)).toBe('unknown')
  })

  it('counts a trial and a paid plan as fine', () => {
    expect(isInGoodStanding('trial')).toBe(true)
    expect(isInGoodStanding('active')).toBe(true)
    expect(isInGoodStanding('expired')).toBe(false)
    expect(isInGoodStanding('delinquent')).toBe(false)
    expect(isInGoodStanding('unknown')).toBe(false)
  })
})

describe('runningPlan', () => {
  it('names the plan of a subscription at Stripe', () => {
    expect(runningPlan(billing({ payment_processor: 'Stripe', subscription: 'Yearly', current_period_end: '2027-06-01T00:00:00Z' }))).toBe('Yearly')
  })

  it('finds none without Stripe, without a paid period, or with a plan it does not know', () => {
    expect(runningPlan(billing({ payment_processor: 'None', subscription: 'Monthly' }))).toBeNull()
    expect(runningPlan(billing({ payment_processor: 'Apple In-App', subscription: 'Monthly', current_period_end: '2027-06-01T00:00:00Z' }))).toBeNull()
    expect(runningPlan(billing({ payment_processor: 'Stripe', subscription: 'Monthly', current_period_end: null }))).toBeNull()
    expect(runningPlan(billing({ payment_processor: 'Stripe', subscription: 'Weekly', current_period_end: '2027-06-01T00:00:00Z' }))).toBeNull()
    expect(runningPlan(undefined)).toBeNull()
  })
})

describe('paywallStep', () => {
  const paidPeriod = { payment_processor: 'Stripe', current_period_end: '2027-06-01T00:00:00Z' }

  it('lets a business without a plan choose one', () => {
    expect(paywallStep(billing({ status: 'Trial' }))).toBe('choose')
    expect(paywallStep(billing({ status: 'Expired' }))).toBe('choose')
    expect(paywallStep(billing({ status: 'Delinquent' }))).toBe('choose')
    expect(paywallStep(undefined)).toBe('choose')
  })

  it('asks for a card when the payment of a running plan failed', () => {
    expect(paywallStep(billing({ status: 'Delinquent', ...paidPeriod }))).toBe('card')
  })

  it('asks nothing of a business that is paid for', () => {
    expect(paywallStep(billing({ status: 'Active', ...paidPeriod }))).toBe('none')
    expect(paywallStep(billing({ status: 'Active', payment_processor: 'Apple In-App' }))).toBe('none')
  })
})

describe('trialDaysLeft', () => {
  const now = new Date('2027-01-01T12:00:00Z')

  it('counts whole days only, as the billing screen does', () => {
    expect(trialDaysLeft(billing({ trial_expire: '2027-01-07T12:00:00Z' }), now)).toBe(6)
    expect(trialDaysLeft(billing({ trial_expire: '2027-01-07T11:00:00Z' }), now)).toBe(5)
    expect(trialDaysLeft(billing({ trial_expire: '2027-01-01T13:00:00Z' }), now)).toBe(0)
  })

  it('is zero once the trial is over or when its end is not known', () => {
    expect(trialDaysLeft(billing({ trial_expire: '2026-12-25T12:00:00Z' }), now)).toBe(0)
    expect(trialDaysLeft(billing({ trial_expire: null }), now)).toBe(0)
    expect(trialDaysLeft(billing({ trial_expire: 'not a date' }), now)).toBe(0)
    expect(trialDaysLeft(undefined, now)).toBe(0)
  })
})

describe('pitchFor', () => {
  const now = new Date('2027-01-01T12:00:00Z')

  it('says how much of a trial is left', () => {
    expect(pitchFor(billing({ status: 'Trial', trial_expire: '2027-01-07T12:00:00Z' }), now)).toEqual({
      headline: 'Keep the books going.',
      fact: 'Your free trial has 6 days left.',
      detail: 'Your free trial has 6 days left. Pick a plan and nothing changes.',
    })
    expect(pitchFor(billing({ status: 'Trial', trial_expire: '2027-01-02T12:00:00Z' }), now).detail).toBe('Your free trial has 1 day left. Pick a plan and nothing changes.')
    expect(pitchFor(billing({ status: 'Trial', trial_expire: null }), now).detail).toBe('Your free trial is on. Pick a plan and nothing changes.')
  })

  it('uses different words for a trial that ended and a payment that failed', () => {
    const ended = pitchFor(billing({ status: 'Expired' }), now)
    const failed = pitchFor(billing({ status: 'Delinquent' }), now)
    expect(ended.headline).toBe('It’s time to choose a plan.')
    expect(ended.detail).toContain('Your free trial is over.')
    // A member who cannot pay is told what happened, and is not asked to enter a card.
    expect(ended.fact).toBe('Your free trial is over.')
    expect(failed.fact).toBe('We could not charge the card for this business.')
    expect(failed.detail).toContain('Enter a card that works')
    expect(failed.headline).toBe('Your payment did not go through.')
    expect(failed.detail).toContain('We could not charge the card')
    expect(failed.detail).not.toContain('trial')
  })

  it('thanks a business that is paid for', () => {
    expect(pitchFor(billing({ status: 'Active' }), now).headline).toBe('You’re all paid up.')
  })

  it('stays neutral while nothing is known', () => {
    expect(pitchFor(undefined, now)).toEqual({
      headline: 'One price, everything included.',
      fact: 'Pick the plan that suits you.',
      detail: 'Pick the plan that suits you. You can cancel any time.',
    })
  })
})
