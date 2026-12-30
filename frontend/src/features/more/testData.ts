//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { Account, Billing, Contact, Invite, Me, User } from '../../api/types'
import { TEST_ACCOUNT, TEST_ME } from '../../test/render'
import { json, type Handler } from '../../test/server'

/** A second business of the test person, which someone else owns. */
export const OTHER_ACCOUNT: Account = { id: 2, name: 'Second Shop', owner_id: 8, locale: 'en-GB', currency: 'GBP', starred: false }

/** The test person with two businesses: they own the open one and are a member of the other. */
export const ME_TWO: Me = { ...TEST_ME, accounts: [TEST_ACCOUNT, OTHER_ACCOUNT] }

/** The test person as a plain member: the open business belongs to Sam. */
export const ME_MEMBER: Me = { ...TEST_ME, accounts: [{ ...TEST_ACCOUNT, owner_id: 8 }] }

/** The owner of the test business, as the list of people has her. */
export const JANE: User = { id: 7, first_name: 'Jane', last_name: 'Baker', email: 'jane@example.com', last_activity: '2026-12-22T10:00:00Z' }

/** A second member. */
export const SAM: User = { id: 8, first_name: 'Sam', last_name: 'Ortiz', email: 'sam@example.com', last_activity: '2026-11-02T10:00:00Z' }

/** Someone who was asked to join and has not answered yet. */
export const PAT_INVITE: Invite = {
  id: 5,
  account_id: 1,
  email: 'pat@example.com',
  first_name: 'Pat',
  last_name: 'Lee',
  message: 'Join our books!',
  created_at: '2026-12-27T12:00:00Z',
  expires_at: '2027-01-03T12:00:00Z',
}

/** The address of an endpoint of the test business. */
export function at(path: string): string {
  return `/api/v3/${TEST_ACCOUNT.id}${path}`
}

/**
 * The endpoint every signed-in screen asks first: who is signed in. Owner of one business unless told otherwise.
 */
export function meRoute(me: Me = TEST_ME): Record<string, Handler> {
  return { 'GET /oauth/me': json(me) }
}

/**
 * The two endpoints a change to the account uses: the save, and the read that checks it was kept.
 */
export function accountRoutes(saved: Account): Record<string, Handler> {
  return { [`PUT ${at('/account')}`]: json(saved), [`GET ${at('/account')}`]: json(saved) }
}

/**
 * Builds a billing record: a trial with no card unless told otherwise.
 */
export function makeBilling(over: Partial<Billing> = {}): Billing {
  return {
    id: 3,
    subscription: 'Monthly',
    status: 'Trial',
    payment_processor: 'None',
    trial_expire: '2099-01-01T00:00:00Z',
    card_brand: '',
    card_last_4: '',
    card_exp_month: 0,
    card_exp_year: 0,
    current_period_start: '0001-01-01T00:00:00Z',
    current_period_end: '0001-01-01T00:00:00Z',
    ...over,
  }
}

/** What turns a billing record into a subscription paid by card. */
export const STRIPE_ACTIVE: Partial<Billing> = {
  status: 'Active',
  payment_processor: 'Stripe',
  card_brand: 'Visa',
  card_last_4: '4242',
  card_exp_month: 8,
  card_exp_year: 2029,
  current_period_start: '2026-12-09T12:00:00Z',
  current_period_end: '2027-01-09T12:00:00Z',
}

/**
 * Builds a contact. Only what a test cares about needs to be given.
 */
export function makeContact(over: Partial<Contact> = {}): Contact {
  return {
    id: 12,
    account_id: 1,
    name: 'Bluebird Coffee',
    first_name: '',
    last_name: '',
    email: '',
    avatar_url: '',
    address: '',
    city: '',
    state: '',
    zip: '',
    phone: '',
    fax: '',
    website: '',
    account_number: '',
    twitter: '',
    facebook: '',
    linkedin: '',
    country: '',
    ...over,
  }
}
