//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import type { Contact } from '../../api/types'

/** The tabs of the list of clients and contacts. */
export type ContactTab = 'clients' | 'everyone' | 'archived'

const LIST = '/settings/clients'

/**
 * Returns the tab an address asks for. Anything unknown is the first one.
 */
export function readTab(params: URLSearchParams): ContactTab {
  const tab = params.get('tab')
  return tab === 'everyone' || tab === 'archived' ? tab : 'clients'
}

/**
 * Writes the tab and the search of the list as a query, or nothing for the first tab without a search. The screens
 * behind the list keep it in their own address, so that their Back returns to the same place.
 */
export function listQuery(params: URLSearchParams, tab: ContactTab = readTab(params)): string {
  const query = new URLSearchParams()
  const search = (params.get('search') ?? '').trim()
  if (tab !== 'clients') query.set('tab', tab)
  if (search) query.set('search', search)
  const text = query.toString()
  return text && `?${text}`
}

/**
 * The address of the list, at the tab and the search the person came from.
 */
export function listAddress(params: URLSearchParams, tab?: ContactTab): string {
  return LIST + listQuery(params, tab)
}

/**
 * The address of the form of a contact.
 */
export function formAddress(id: number, params: URLSearchParams): string {
  return `${LIST}/${id}${listQuery(params)}`
}

/**
 * The address of the page of a client.
 */
export function clientAddress(id: number, params: URLSearchParams): string {
  return `/clients/${id}${listQuery(params)}`
}

/**
 * The address a contact in the list opens: a page for a client, and the form for anybody else.
 */
export function contactAddress(contact: Pick<Contact, 'id' | 'is_client'>, params: URLSearchParams): string {
  return contact.is_client ? clientAddress(contact.id, params) : formAddress(contact.id, params)
}

/**
 * The address of the form for somebody new. From the list of everyone it starts as a plain contact.
 */
export function newContactAddress(params: URLSearchParams): string {
  const query = listQuery(params)
  if (readTab(params) !== 'everyone') return `${LIST}/new${query}`
  return `${LIST}/new?kind=contact&${query.slice(1)}`
}
