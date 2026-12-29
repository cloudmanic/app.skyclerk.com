//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { api } from '../lib/api'
import { getSession, signIn } from '../lib/session'

/** The signed-in person's own name and email. All three are needed. */
export interface ProfileInput {
  first_name: string
  last_name: string
  email: string
}

/** A change of password. `confirm` is the new password typed a second time. */
export interface PasswordInput {
  current: string
  password: string
  confirm: string
}

/**
 * Saves the signed-in person's name and email. The server answers with nothing, so load the person
 * again afterwards (`useRefreshMe`). The email kept for the sign-in form follows the change, because
 * the server matches a sign-in email exactly. A refusal comes as one message and names no field.
 */
export async function updateProfile(input: ProfileInput): Promise<void> {
  const email = input.email.trim()
  await api.put('/me', { first_name: input.first_name.trim(), last_name: input.last_name.trim(), email })
  const { token, userId } = getSession()
  if (token && userId) signIn({ token, userId, email })
}

/**
 * Changes the signed-in person's password. Other devices stay signed in. A refusal comes as one message
 * and names no field, so show it above the form.
 */
export async function changePassword(input: PasswordInput): Promise<void> {
  await api.post('/me/change-password', { current: input.current, password: input.password, confirm: input.confirm })
}

/**
 * Tells the server to forget a sign-in, so its token stops working. It never throws: signing out on
 * this device must work with no connection too. Pass the token when the session has been cleared already.
 */
export async function serverLogout(token: string | null = getSession().token): Promise<void> {
  if (!token) return
  try {
    await api.get('/oauth/logout', { scope: 'root', query: { access_token: token } })
  } catch {
    // Nothing to do: the sign-in is forgotten on this device either way.
  }
}
