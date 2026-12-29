//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { passwordProblems } from './passwords'

/** The longest name the account settings accept, so a longer one here could never be saved again. */
export const MAX_COMPANY_LENGTH = 50

/** What the person typed on the sign-up form. */
export interface RegisterFields {
  first: string
  last: string
  email: string
  password: string
  confirm: string
  /** Names the first business. Not asked for when the person was invited into one. */
  company: string
}

/** The fields that can hold a problem, from the top of the form to the bottom. */
export const CHECKED_FIELDS = ['first', 'last', 'email', 'password', 'confirm'] as const

/** One field that can hold a problem. */
export type CheckedField = (typeof CHECKED_FIELDS)[number]

/** What is wrong with each field. A field that passed is left out. */
export type RegisterProblems = Partial<Record<CheckedField, string>>

/**
 * Says whether text has the shape of an email address. The server has the last word; this only catches
 * slips such as a missing "@" before the form is sent.
 */
export function looksLikeEmail(text: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)
}

/**
 * Checks the sign-up form and returns a message for every field that would be refused.
 */
export function registerProblems(fields: RegisterFields): RegisterProblems {
  const problems: RegisterProblems = {}
  if (!fields.first.trim()) problems.first = 'Please provide your first name.'
  if (!fields.last.trim()) problems.last = 'Please provide your last name.'
  const email = fields.email.trim()
  if (!email) problems.email = 'Please provide an email.'
  else if (!looksLikeEmail(email)) problems.email = 'That does not look like an email address.'
  const passwords = passwordProblems(fields.password, fields.confirm)
  if (passwords.password) problems.password = passwords.password
  if (passwords.confirm) problems.confirm = passwords.confirm
  return problems
}

/**
 * Returns the first field with a problem, so the form can put the keyboard there.
 */
export function firstProblem(problems: RegisterProblems): CheckedField | null {
  return CHECKED_FIELDS.find((field) => problems[field]) ?? null
}

/**
 * Returns the name the server gives the first business when none is typed, to show as the field's example.
 */
export function defaultCompany(first: string): string {
  const name = first.trim()
  return name ? `${name}'s Skyclerk` : ''
}
