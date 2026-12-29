//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { api, ApiError } from '../../lib/api'
import { config } from '../../lib/config'
import { signIn } from '../../lib/session'

/** What the server returns for a good sign-in. */
interface TokenAnswer {
  access_token: string
  user_id: number
}

/**
 * Signs in with an email and a password, and stores the sign-in. The email is sent as typed apart from
 * the spaces around it, because the server matches it exactly.
 */
export async function login(email: string, password: string): Promise<void> {
  const username = email.trim()
  const answer = await api.post<TokenAnswer>('/oauth/token', { username, password, client_id: config.clientId, grant_type: 'password' }, { scope: 'root' })
  signIn({ token: answer.access_token, userId: answer.user_id, email: username })
}

/**
 * Asks the server to email a link that sets another password. The email is trimmed the way sign-in trims it.
 */
export async function forgotPassword(email: string): Promise<void> {
  await api.post('/forgot-password', { email: email.trim() }, { scope: 'root' })
}

/**
 * Sets another password with the one-time code from the emailed link. It does not sign the person in.
 */
export async function resetPassword(hash: string, password: string): Promise<void> {
  await api.post('/reset-password', { hash, password }, { scope: 'root' })
}

/** What the server needs to draw the security check. */
interface RegistrationConfig {
  site_key: string
}

/**
 * Gets the public key of the security check that guards sign-up.
 */
export async function fetchRegistrationConfig(): Promise<string> {
  const answer = await api.get<RegistrationConfig | null>('/registration-config', { scope: 'root' })
  if (!answer?.site_key) throw new ApiError(503, 'Registration is temporarily unavailable. Please try again later.')
  return answer.site_key
}

/** What the sign-up form sends. */
export interface RegisterValues {
  first: string
  last: string
  email: string
  password: string
  /** Names the first business. The server makes up a name when it is empty. */
  company: string
  /** The code from an invite email. With it the person joins that business and no new one is made. */
  inviteToken: string
  /** Proof that the security check was passed. It works once. */
  turnstileToken: string
}

/** What the server returns for a new person: a sign-in and the business they landed in. */
export interface RegisterAnswer {
  access_token: string
  user_id: number
  account_id: number
}

/**
 * Creates a person, with a first business or inside the business that invited them. The answer is a
 * sign-in, which the caller stores.
 */
export async function register(values: RegisterValues): Promise<RegisterAnswer> {
  const body = {
    client_id: config.clientId,
    password: values.password,
    email: values.email,
    first: values.first,
    last: values.last,
    company: values.company,
    token: values.inviteToken,
    turnstile_token: values.turnstileToken,
  }
  return api.post<RegisterAnswer>('/register', body, { scope: 'root' })
}
