//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { Stripe } from '@stripe/stripe-js'
import { vi, type Mock } from 'vitest'
import type { Account, Billing, Me } from '../../api/types'
import { TEST_ACCOUNT, TEST_ME } from '../../test/render'
import { json, mockServer, type Handler, type MockServer } from '../../test/server'

/** One of Stripe's card boxes, as a test sees it. */
export interface FakeCardBox {
  /** What the app asked for: the look, the placeholder. */
  options: Record<string, unknown>
  mount: Mock
  update: Mock
  destroy: Mock
  /** Pretends Stripe reported something about the box, such as a change with an error. */
  emit: (event: string, payload: unknown) => void
}

/** A stand-in for Stripe that never leaves the test. */
export interface FakeStripe {
  /** Hand this to the mocked `loadStripe`. */
  stripe: Stripe
  /** The boxes the app made, by Stripe's names: `cardNumber`, `cardExpiry`, `cardCvc`. */
  boxes: Record<string, FakeCardBox>
  /** What Stripe was asked to turn into a token. */
  createToken: Mock
}

/**
 * Builds the stand-in. Taking a card gives the token `tok_test_1` until a test says otherwise.
 */
export function fakeStripe(): FakeStripe {
  const boxes: Record<string, FakeCardBox> = {}
  const createToken = vi.fn(async (): Promise<unknown> => ({ token: { id: 'tok_test_1' } }))
  const stripe = {
    elements: () => ({
      create: (type: string, options: Record<string, unknown>) => {
        const handlers: Record<string, (payload: unknown) => void> = {}
        const box: FakeCardBox & { on: (event: string, handler: (payload: unknown) => void) => void } = {
          options,
          mount: vi.fn(),
          update: vi.fn(),
          destroy: vi.fn(),
          on: (event, handler) => {
            handlers[event] = handler
          },
          emit: (event, payload) => handlers[event]?.(payload),
        }
        boxes[type] = box
        return box
      },
    }),
    createToken,
  }
  return { stripe: stripe as unknown as Stripe, boxes, createToken }
}

/** Billing as the server sends it for a business in its free trial. */
export function billingFixture(values: Partial<Billing> = {}): Billing {
  return {
    id: 3,
    subscription: 'Monthly',
    status: 'Trial',
    payment_processor: 'None',
    trial_expire: '2099-01-07T12:00:00Z',
    card_brand: '',
    card_last_4: '',
    card_exp_month: 0,
    card_exp_year: 0,
    current_period_start: '0001-01-01T00:00:00Z',
    current_period_end: '0001-01-01T00:00:00Z',
    ...values,
  }
}

/** A second business of the test person, which someone else owns. */
export const OTHER_ACCOUNT: Account = { id: 2, name: 'Wells Rentals', owner_id: 99, locale: 'en-US', currency: 'USD', starred: false }

/** The test person with the businesses a test needs. They own the first one unless told otherwise. */
export function meWith(accounts: Account[] = [TEST_ACCOUNT]): Me {
  return { ...TEST_ME, accounts }
}

/** Where the pretend server keeps the test business's billing. */
export const BILLING_ROUTE = 'GET /api/v3/1/account/billing'

/** Where the pretend server keeps the signed-in person. */
export const ME_ROUTE = 'GET /oauth/me'

interface PaywallServerOptions {
  /** The signed-in person. They own one business unless told otherwise. */
  me?: Me
  /** What differs from a business in its free trial. */
  billing?: Partial<Billing>
  /** A whole answer for the billing call, such as a failure. It wins over `billing`. */
  billingAnswer?: Handler
  /** Any other endpoint the screen under test calls. */
  routes?: Record<string, Handler>
}

/**
 * Stands in for the server behind a paywall screen: the signed-in person, their billing, and whatever else
 * a test names.
 */
export function paywallServer({ me = meWith(), billing = {}, billingAnswer, routes = {} }: PaywallServerOptions = {}): MockServer {
  return mockServer({ [ME_ROUTE]: json(me), [BILLING_ROUTE]: billingAnswer ?? json(billingFixture(billing)), ...routes })
}

/** What the server says about a business whose card is charged by Stripe on a plan. */
export const STRIPE_PLAN: Partial<Billing> = { payment_processor: 'Stripe', subscription: 'Yearly', current_period_end: '2099-06-01T00:00:00Z' }

/** The test person as a member of a business someone else owns. */
export const MEMBER_ME: Me = meWith([{ ...TEST_ACCOUNT, owner_id: 99 }])
