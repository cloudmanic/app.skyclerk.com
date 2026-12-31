//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

const env = import.meta.env

/**
 * The values that differ between a developer's computer and production. The production values are the
 * defaults, so a production build needs no settings file; an `.env.<mode>` file replaces them for
 * development and tests. None of them is a secret: every one is sent to the browser.
 */
export const config = {
  /** Where the API lives. Empty means the address the app itself was loaded from. */
  apiBase: String(env.VITE_API_BASE ?? '').replace(/\/+$/, ''),
  /** The OAuth client the server knows this app by. */
  clientId: String(env.VITE_CLIENT_ID ?? 'p9KgPZ50YGrcTOb'),
  /** The Mixpanel project. Empty turns tracking off. */
  mixpanelKey: String(env.VITE_MIXPANEL_KEY ?? '5974bde1c90a5606add2695a17b2db10'),
  /** Stripe's publishable key, for the card form. */
  stripeKey: String(env.VITE_STRIPE_PUB_KEY ?? 'pk_live_IvztqK6bGl8SsECAHj059DAT007X5O2IAT'),
  /** True in a build for a pull request's sandbox, where a link may fill in the sign-in form. */
  previewLogin: env.VITE_PREVIEW_LOGIN === 'true',
  /** What the browser tab reads before the name of the screen. */
  titlePrefix: 'Skyclerk | ',
  /** Where people write for help. */
  supportEmail: 'help@skyclerk.com',
}

/** How many receipts a month a plan includes. The server does not send this number. */
export const SNAPCLERK_MONTHLY_LIMIT = 100

/** What the plans cost. The server does not send prices, and they are charged in US dollars. */
export const PLANS = {
  Monthly: { name: 'Monthly', price: 6, per: 'month' },
  Yearly: { name: 'Yearly', price: 60, per: 'year' },
} as const

/** The name of a plan as the server knows it. */
export type PlanName = keyof typeof PLANS
