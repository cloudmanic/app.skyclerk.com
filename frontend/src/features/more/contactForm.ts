//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { ContactFields } from '../../api/contacts'
import type { Contact } from '../../api/types'
import { ApiError } from '../../lib/api'
import { fullName } from '../../lib/text'
import { DEFAULT_COUNTRY } from './countries'
import { isEmail } from './forms'

/** The server's words for a contact without a name. The form says the same before it asks the server. */
export const NAME_REQUIRED = 'A company name or contact first and last name is required.'

/** Every field of a contact beyond its names. */
const DETAILS = ['email', 'phone', 'fax', 'website', 'address', 'city', 'state', 'zip', 'country', 'account_number', 'twitter', 'facebook', 'linkedin'] as const satisfies readonly (keyof ContactFields)[]

const ALL_FIELDS = ['name', 'first_name', 'last_name', ...DETAILS] as const

/** A message and the field of the form it is shown under. */
export interface ContactProblem {
  field: 'name' | 'last_name'
  text: string
}

/**
 * The form of a contact that does not exist yet.
 */
export function emptyContact(): ContactFields {
  const fields = {} as ContactFields
  for (const field of ALL_FIELDS) fields[field] = ''
  return { ...fields, country: DEFAULT_COUNTRY }
}

/**
 * The form of a stored contact. A field the server left out reads as empty, so it is never sent as "undefined".
 */
export function contactFields(contact: Contact): ContactFields {
  const fields = {} as ContactFields
  for (const field of ALL_FIELDS) fields[field] = contact[field] ?? ''
  return fields
}

/**
 * Says whether any field beyond the names is filled in, so a phone opens the details by itself.
 */
export function hasDetails(fields: ContactFields): boolean {
  return DETAILS.some((field) => fields[field].trim() !== '')
}

/**
 * Returns what is missing, or null. The server only checks this for a contact it does not know, and
 * would store an existing one without any name.
 */
export function contactProblem(fields: ContactFields): ContactProblem | null {
  if (fields.name.trim() || (fields.first_name.trim() && fields.last_name.trim())) return null
  return { field: 'name', text: NAME_REQUIRED }
}

/**
 * Returns the server's complaint about the name with the field it belongs under, or null when the error
 * is about something else. A clash of two people's names is shown at the names, not at the empty company.
 */
export function contactServerProblem(error: unknown, fields: ContactFields): ContactProblem | null {
  if (!(error instanceof ApiError) || !error.fields.name) return null
  const text = error.fields.name
  return { field: !fields.name.trim() && text !== NAME_REQUIRED ? 'last_name' : 'name', text }
}

/**
 * The person behind a contact, as "First Last".
 */
export function personName(contact: Pick<Contact, 'first_name' | 'last_name'>): string {
  return fullName(contact.first_name, contact.last_name)
}

/**
 * The quiet lines under a contact's name in a list: the person at a company, then the first way to reach them.
 */
export function contactDetail(contact: Pick<Contact, 'name' | 'first_name' | 'last_name' | 'email' | 'phone'>): string[] {
  const person = contact.name?.trim() ? personName(contact) : ''
  return [person, contact.email?.trim() || contact.phone?.trim() || ''].filter(Boolean)
}

/**
 * The address to open for a website typed with or without "https://", or null for text that is no address.
 */
export function websiteLink(website: string): string | null {
  const text = website.trim()
  if (!text || /\s/.test(text)) return null
  try {
    const url = new URL(text.includes('://') ? text : `https://${text}`)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

/**
 * The link that calls a phone number, or null when there are no digits in it.
 */
export function phoneLink(phone: string): string | null {
  const digits = phone.replace(/[^\d+]/g, '')
  return /\d/.test(digits) ? `tel:${digits}` : null
}

/**
 * The link that writes an email, or null for text that is no address.
 */
export function emailLink(email: string): string | null {
  return isEmail(email) ? `mailto:${encodeURIComponent(email.trim()).replace(/%40/g, '@')}` : null
}
