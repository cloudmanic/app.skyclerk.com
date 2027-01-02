//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { track } from '../lib/analytics'
import { api } from '../lib/api'
import { orEmpty } from './normalize'
import { useAccountQuery, type ReadOptions } from './query'
import type { ClientPerson } from './types'

/** Everything about a person that can be saved. */
export type ClientPersonFields = Omit<ClientPerson, 'id' | 'contact_id' | 'client_uuid'>

/**
 * Builds the body the server takes for a person. All of it is always sent, because the server replaces the whole
 * person.
 */
function personBody({ first_name, last_name, email, title, phone, invoice_to }: ClientPersonFields): ClientPersonFields {
  return { first_name: first_name.trim(), last_name: last_name.trim(), email: email.trim(), title: title.trim(), phone, invoice_to }
}

/**
 * Gets the people at a client, by name. It asks for more than a client can have, so nobody is left out.
 */
export async function listClientPeople(contactId: number): Promise<ClientPerson[]> {
  return orEmpty(await api.get<ClientPerson[] | null>(`/contacts/${contactId}/people`, { query: { limit: 500 } }))
}

/**
 * Adds a person to a client. The same `clientUuid` again returns the person that was made the first time, so a try
 * after a lost reply makes no second one.
 */
export async function createClientPerson(contactId: number, person: ClientPersonFields, clientUuid: string): Promise<ClientPerson> {
  const saved = await api.post<ClientPerson>(`/contacts/${contactId}/people`, { ...personBody(person), client_uuid: clientUuid })
  track('client-person-create')
  return saved
}

/**
 * Saves a person. The whole person has to be passed, not only what changed.
 */
export async function updateClientPerson(id: number, person: ClientPersonFields): Promise<ClientPerson> {
  const saved = await api.put<ClientPerson>(`/client-people/${id}`, personBody(person))
  track('client-person-update')
  return saved
}

/**
 * Removes a person from a client. Invoices that were sent to them stay as they are.
 */
export async function deleteClientPerson(id: number): Promise<void> {
  await api.delete(`/client-people/${id}`)
  track('client-person-delete')
}

/**
 * The people at a client. It waits until the id is known, and `refresh('contacts')` loads it again.
 */
export function useClientPeople(contactId: number | null | undefined, options: ReadOptions = {}) {
  return useAccountQuery(['contacts', 'people', contactId], () => listClientPeople(Number(contactId)), { ...options, enabled: Boolean(contactId) && (options.enabled ?? true) })
}
