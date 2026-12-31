//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

/** The server refuses shorter passwords. */
export const MIN_PASSWORD_LENGTH = 6

/** What is wrong with a new password and with its repeat. Null means that field passed. */
export interface PasswordProblems {
  password: string | null
  confirm: string | null
}

/**
 * Checks a new password and its repeat. The repeat is only compared once the password itself is good,
 * so the person fixes one thing at a time.
 */
export function passwordProblems(password: string, confirm: string): PasswordProblems {
  if (!password) return { password: 'Please choose a password.', confirm: null }
  if (password.length < MIN_PASSWORD_LENGTH) return { password: `Your password needs at least ${MIN_PASSWORD_LENGTH} characters.`, confirm: null }
  return { password: null, confirm: password === confirm ? null : 'Your passwords did not match each other.' }
}
