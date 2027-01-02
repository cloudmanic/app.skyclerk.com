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

/** The fields that few contacts have. They stay folded away until one of them is filled in. */
const MORE_DETAILS = ['fax', 'twitter', 'facebook', 'linkedin', 'account_number'] as const satisfies readonly (keyof ContactFields)[]

/** Every field of a contact that is typed. */
const TEXT_FIELDS = ['name', 'first_name', 'last_name', 'email', 'phone', 'website', 'address', 'address2', 'city', 'state', 'zip', 'country', ...MORE_DETAILS] as const

/** A field of the form that takes text. */
export type ContactTextField = (typeof TEXT_FIELDS)[number]

/** The form of a contact. It always has every field, so that a save never empties one by leaving it out. */
export type ContactForm = Required<ContactFields>

/** A message and the field of the form it is shown under. */
export interface ContactProblem {
  field: 'name' | 'last_name'
  text: string
}

/**
 * The form of a contact that does not exist yet.
 */
export function emptyContact(isClient: boolean): ContactForm {
  const fields = { is_client: isClient } as ContactForm
  for (const field of TEXT_FIELDS) fields[field] = ''
  return { ...fields, country: DEFAULT_COUNTRY }
}

/**
 * The form of a stored contact. A field the server left out reads as empty, so it is never sent as "undefined".
 */
export function contactFields(contact: Contact): ContactForm {
  const fields = { is_client: Boolean(contact.is_client) } as ContactForm
  for (const field of TEXT_FIELDS) fields[field] = contact[field] ?? ''
  return fields
}

/**
 * Says whether any of the folded fields is filled in, so that the form opens them by itself.
 */
export function hasDetails(fields: ContactForm): boolean {
  return MORE_DETAILS.some((field) => fields[field].trim() !== '')
}

/**
 * Says whether two forms would be saved as the same contact. Spaces at the ends are not saved.
 */
export function isSameForm(a: ContactForm, b: ContactForm): boolean {
  return a.is_client === b.is_client && TEXT_FIELDS.every((field) => a[field].trim() === b[field].trim())
}

/**
 * Returns what is missing, or null. The server only checks this for a contact it does not know, and
 * would store an existing one without any name.
 */
export function contactProblem(fields: ContactForm): ContactProblem | null {
  if (fields.name.trim() || (fields.first_name.trim() && fields.last_name.trim())) return null
  return { field: 'name', text: NAME_REQUIRED }
}

/**
 * Returns the server's complaint about the name with the field it belongs under, or null when the error
 * is about something else. A clash of two people's names is shown at the names, not at the empty company.
 */
export function contactServerProblem(error: unknown, fields: ContactForm): ContactProblem | null {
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
 * The lines of a contact's address, in the order a letter has them. A country alone is no address: every new contact
 * starts with one.
 */
export function addressLines(contact: Pick<Contact, 'address' | 'address2' | 'city' | 'state' | 'zip' | 'country'>): string[] {
  const clean = (text: string | undefined) => (text ?? '').trim()
  const region = [clean(contact.state), clean(contact.zip)].filter(Boolean).join(' ')
  const lines = [clean(contact.address), clean(contact.address2), [clean(contact.city), region].filter(Boolean).join(', ')].filter(Boolean)
  return lines.length > 0 ? [...lines, clean(contact.country)].filter(Boolean) : []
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
