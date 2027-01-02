//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { track } from '../lib/analytics'
import { api, ApiError, type Page } from '../lib/api'
import { fullName } from '../lib/text'
import { getPage } from './normalize'
import { useAccountPages, useAccountQuery, type ReadOptions } from './query'
import type { Contact } from './types'

/** How many contacts a list or a picker asks for at a time. */
export const CONTACTS_PAGE_SIZE = 50

/** What the server works out or sets itself. */
type ServerFields = 'id' | 'account_id' | 'avatar_url' | 'archived_at' | 'display_name' | 'active_project_count' | 'unbilled_cents' | 'outstanding_cents' | 'late_cents'

/** Everything about a contact that can be typed in. */
export type ContactFields = Omit<Contact, ServerFields>

/** The parts of a contact a form has filled in. Needs a company name, or a first and a last name. */
export type ContactInput = Partial<ContactFields>

/** Clients, every contact that is not archived, or archived clients. */
export type ContactKind = 'clients' | 'all' | 'archived'

/** Which contacts to list. */
export interface ContactListParams {
  /** Without a kind the list has every contact, archived clients too, and no figures. */
  kind?: ContactKind
  /** Finds contacts whose company, first or last name holds this text. With a kind it also finds emails and people. */
  search?: string
  /** How many a page. 0 asks for every contact at once. */
  limit?: number
  page?: number
  /** `display_name` mixes companies and people by the name they go by. */
  order?: 'ContactsName' | 'ContactsId' | 'display_name'
  sort?: 'ASC' | 'DESC'
}

const FIELD_NAMES = [
  'name',
  'first_name',
  'last_name',
  'email',
  'phone',
  'fax',
  'address',
  'city',
  'state',
  'zip',
  'country',
  'website',
  'account_number',
  'twitter',
  'facebook',
  'linkedin',
] as const satisfies readonly (keyof ContactFields)[]

/**
 * Returns the name a contact goes by: the company, or else the person.
 */
export function contactName(contact: Pick<Contact, 'name' | 'first_name' | 'last_name'> | null | undefined): string {
  if (!contact) return ''
  return (contact.name ?? '').trim() || fullName(contact.first_name, contact.last_name)
}

/**
 * Builds the body the server takes for a contact. Every old field is always sent, because the server saves
 * one that is left out as empty. It keeps the second address line and the client mark when they are left out, so
 * a caller that does not know them must not send them.
 */
export function contactBody(input: ContactInput): ContactFields {
  const body = {} as ContactFields
  for (const field of FIELD_NAMES) body[field] = String(input[field] ?? '').trim()
  if (input.address2 !== undefined) body.address2 = input.address2.trim()
  if (input.is_client !== undefined) body.is_client = input.is_client
  return body
}

/**
 * Gets one page of the contacts, sorted by company name unless asked otherwise.
 */
export function listContacts({ kind, search, limit = CONTACTS_PAGE_SIZE, page = 1, order, sort }: ContactListParams = {}): Promise<Page<Contact>> {
  return getPage<Contact>('/contacts', { kind, page, limit, search: search?.trim(), order, sort })
}

/**
 * Gets one contact.
 */
export function getContact(id: number): Promise<Contact> {
  return api.get<Contact>(`/contacts/${id}`)
}

/**
 * Adds a contact. The server refuses a name that is already in use, with a message under the `name` field.
 */
export async function createContact(input: ContactInput): Promise<Contact> {
  const contact = await api.post<Contact>('/contacts', contactBody(input))
  track('contact-create')
  return contact
}

/**
 * Saves a contact. The whole contact has to be passed, not only what changed, because the server
 * empties every field that is missing.
 */
export async function updateContact(id: number, contact: ContactFields): Promise<Contact> {
  const saved = await api.put<Contact>(`/contacts/${id}`, contactBody(contact))
  track('contact-update')
  return saved
}

/**
 * Puts a client away. The server refuses while it has projects that are not archived.
 */
export async function archiveContact(id: number): Promise<Contact> {
  const saved = await api.post<Contact>(`/contacts/${id}/archive`)
  track('client-archive')
  return saved
}

/**
 * Brings an archived client back. Its projects stay archived.
 */
export async function restoreContact(id: number): Promise<Contact> {
  const saved = await api.post<Contact>(`/contacts/${id}/restore`)
  track('client-restore')
  return saved
}

/**
 * Deletes a contact, and the people of a client with it. The server refuses while an entry, a project or an invoice
 * still uses it.
 */
export async function deleteContact(id: number): Promise<void> {
  await api.delete(`/contacts/${id}`)
  track('contact-delete')
}

/**
 * Says whether a stored contact is the one a form describes: the same company, or with no company the same person.
 */
function isSameContact(contact: Contact, wanted: ContactFields): boolean {
  if (wanted.name) return contact.name === wanted.name
  return contact.first_name === wanted.first_name && contact.last_name === wanted.last_name
}

/**
 * Returns the stored contact for a name: the one that exists already, or a new one. An entry is saved
 * with the id this gives, because an entry sent with only a person's name can be filed under a
 * different contact by the server.
 */
export async function findOrCreateContact(input: ContactInput): Promise<Contact> {
  try {
    return await createContact(input)
  } catch (error) {
    // A refused name usually means the contact is there already, so it is looked up before giving up.
    if (!(error instanceof ApiError) || !error.fields.name) throw error
    const wanted = contactBody(input)
    const found = await listContacts({ search: wanted.name || wanted.last_name, limit: 0 })
    const matches = found.items.filter((contact) => isSameContact(contact, wanted))
    const match = matches.find((contact) => contact.name === wanted.name) ?? matches[0]
    if (!match) throw error
    return match
  }
}

/**
 * One page of the contacts.
 */
export function useContacts(params: ContactListParams = {}, options?: ReadOptions) {
  return useAccountQuery(['contacts', 'list', params], () => listContacts(params), options)
}

/**
 * The contacts as one growing list, for a "load more" button.
 */
export function useContactsInfinite(params: Omit<ContactListParams, 'page'> = {}, options?: ReadOptions) {
  return useAccountPages(['contacts', 'infinite', params], (page) => listContacts({ ...params, page }), options)
}

/**
 * One contact. It waits until the id is known.
 */
export function useContact(id: number | null | undefined, options: ReadOptions = {}) {
  return useAccountQuery(['contacts', 'one', id], () => getContact(Number(id)), { ...options, enabled: Boolean(id) && (options.enabled ?? true) })
}
