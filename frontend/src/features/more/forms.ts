//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { Account } from '../../api/types'

/** The message for each field of a form that did not pass. A field that passed has no key. */
export type Problems<Field extends string> = Partial<Record<Field, string>>

/** The longest name the server takes for a business. */
export const ACCOUNT_NAME_MAX = 50

/** The shortest password the server takes. */
export const PASSWORD_MIN = 6

/**
 * Says whether a text can be an email address. The server has the last word; this only catches slips.
 */
export function isEmail(text: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text.trim())
}

/**
 * Says whether any field of a form did not pass.
 */
export function hasProblems(problems: Problems<string>): boolean {
  return Object.values(problems).some(Boolean)
}

/**
 * Returns what is wrong with the name of a business that exists, or null.
 */
export function accountNameProblem(name: string): string | null {
  const clean = name.trim()
  if (!clean) return 'Account name can not be empty.'
  return clean.length > ACCOUNT_NAME_MAX ? 'The name is too long.' : null
}

/**
 * Returns what is wrong with the name for another business, or null. The server takes any name, so this
 * is the only check that keeps two of a person's businesses from reading the same.
 */
export function newAccountNameProblem(name: string, accounts: Account[]): string | null {
  const clean = name.trim().toLowerCase()
  if (!clean) return 'Please enter an account name.'
  if (accounts.some((account) => account.name.trim().toLowerCase() === clean)) return 'Account name is already in use.'
  return accountNameProblem(name)
}

/** The fields of a person: the profile form and the invite form share them. */
export type PersonField = 'firstName' | 'lastName' | 'email'

/**
 * Checks a person's name and email. The two forms differ only in how the server words a bad email.
 */
export function personProblems(values: Record<PersonField, string>, badEmail: string = 'Email address is not a valid format.'): Problems<PersonField> {
  const problems: Problems<PersonField> = {}
  if (!values.firstName.trim()) problems.firstName = 'First name field is required.'
  if (!values.lastName.trim()) problems.lastName = 'Last name field is required.'
  if (!values.email.trim()) problems.email = 'Email field is required.'
  else if (!isEmail(values.email)) problems.email = badEmail
  return problems
}

/**
 * Finds the field a message from the server is about. The server sends these as one sentence with no
 * field name, so the sentence is all there is to go by. Null means it belongs under the whole form.
 */
export function personFieldOf(message: string): PersonField | null {
  if (/^first name/i.test(message)) return 'firstName'
  if (/^last name/i.test(message)) return 'lastName'
  if (/email|already part of this account/i.test(message)) return 'email'
  return null
}

/** The fields of the form that changes a password. */
export type PasswordField = 'current' | 'next' | 'confirm'

/**
 * Checks a change of password before it is sent.
 */
export function passwordProblems(values: Record<PasswordField, string>): Problems<PasswordField> {
  const incomplete = 'Please fill out all fields.'
  const problems: Problems<PasswordField> = {}
  if (!values.current) problems.current = incomplete
  if (!values.next) problems.next = incomplete
  else if (values.next.length < PASSWORD_MIN) problems.next = `Please use at least ${PASSWORD_MIN} characters.`
  if (!values.confirm) problems.confirm = incomplete
  else if (values.confirm !== values.next) problems.confirm = 'Passwords did not match.'
  return problems
}

/**
 * Finds the field a refusal to change the password is about, or null for the whole form.
 */
export function passwordFieldOf(message: string): PasswordField | null {
  if (/match/i.test(message)) return 'confirm'
  if (/at least|characters/i.test(message)) return 'next'
  if (/current password/i.test(message)) return 'current'
  return null
}
