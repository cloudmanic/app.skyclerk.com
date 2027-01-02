//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { track } from '../lib/analytics'
import { signInForTest } from '../test/render'
import { fail, failFields, json, mockServer, NO_CONTENT, page } from '../test/server'
import {
  archiveContact,
  contactBody,
  contactName,
  CONTACTS_PAGE_SIZE,
  createContact,
  deleteContact,
  findOrCreateContact,
  getContact,
  listContacts,
  restoreContact,
  updateContact,
  useContact,
  useContacts,
  useContactsInfinite,
  type ContactFields,
} from './contacts'
import { contactFixture, renderApiHook } from './testing'

vi.mock('../lib/analytics', () => ({ identify: vi.fn(), resetAnalytics: vi.fn(), track: vi.fn() }))

/** Every field of a contact, empty. */
const EMPTY: ContactFields = {
  name: '',
  first_name: '',
  last_name: '',
  email: '',
  phone: '',
  fax: '',
  address: '',
  city: '',
  state: '',
  zip: '',
  country: '',
  website: '',
  account_number: '',
  twitter: '',
  facebook: '',
  linkedin: '',
}

beforeEach(() => {
  vi.mocked(track).mockClear()
  signInForTest()
})

describe('contactName', () => {
  it('prefers the company, then the person', () => {
    expect(contactName({ name: 'Home Depot', first_name: 'Sam', last_name: 'Ortiz' })).toBe('Home Depot')
    expect(contactName({ name: '', first_name: 'Sam', last_name: 'Ortiz' })).toBe('Sam Ortiz')
    expect(contactName({ name: '  ', first_name: 'Sam', last_name: '' })).toBe('Sam')
  })

  it('is empty for no contact', () => {
    expect(contactName(null)).toBe('')
    expect(contactName(undefined)).toBe('')
    expect(contactName({ name: '', first_name: '', last_name: '' })).toBe('')
  })
})

describe('contactBody', () => {
  it('sends every field, trimmed, with empty text for what is missing', () => {
    expect(contactBody({ name: '  Home Depot ', email: ' pro@homedepot.test ' })).toEqual({ ...EMPTY, name: 'Home Depot', email: 'pro@homedepot.test' })
  })

  it('leaves out what the server sets itself', () => {
    const body = contactBody(contactFixture())
    expect(body).not.toHaveProperty('id')
    expect(body).not.toHaveProperty('account_id')
    expect(body).not.toHaveProperty('avatar_url')
    expect(Object.keys(body)).toHaveLength(16)
  })

  it('sends the second address line and the client mark only when they are given, and never the figures', () => {
    const body = contactBody(contactFixture({ address2: ' Suite 4 ', is_client: false, archived_at: null, display_name: 'Home Depot', active_project_count: 2, unbilled_cents: 5, outstanding_cents: 6, late_cents: 7 }))
    expect(Object.keys(body)).toHaveLength(18)
    expect(body).toMatchObject({ address2: 'Suite 4', is_client: false })
    expect(contactBody({ name: 'Acme' })).not.toHaveProperty('is_client')
    expect(contactBody({ name: 'Acme' })).not.toHaveProperty('address2')
  })
})

describe('listContacts', () => {
  it('asks for the first fifty by default', async () => {
    const server = mockServer({ 'GET /api/v3/1/contacts': page([contactFixture()], { limit: 50, total: 1 }) })
    const result = await listContacts()
    expect(server.requests[0].query).toEqual({ page: '1', limit: String(CONTACTS_PAGE_SIZE) })
    expect(result.items).toEqual([contactFixture()])
    expect(result).toMatchObject({ total: 1, lastPage: true })
  })

  it('sends the search, the paging and the order', async () => {
    const server = mockServer({ 'GET /api/v3/1/contacts': page([]) })
    await listContacts({ search: ' depot ', limit: 5, page: 2, order: 'ContactsId', sort: 'DESC' })
    expect(server.requests[0].query).toEqual({ page: '2', limit: '5', search: 'depot', order: 'ContactsId', sort: 'DESC' })
  })

  it('sends the kind, and the order of the names people go by', async () => {
    const server = mockServer({ 'GET /api/v3/1/contacts': page([]) })
    await listContacts({ kind: 'archived', order: 'display_name' })
    expect(server.requests[0].query).toEqual({ kind: 'archived', page: '1', limit: '50', order: 'display_name' })
  })

  it('can ask for every contact at once, and knows that list has no next page', async () => {
    const server = mockServer({ 'GET /api/v3/1/contacts': page([contactFixture(), contactFixture({ id: 52 })], { limit: 0, lastPage: false, total: 2 }) })
    const result = await listContacts({ limit: 0 })
    expect(server.requests[0].query).toEqual({ page: '1', limit: '0' })
    expect(result.lastPage).toBe(true)
  })

  it('throws what the server said', async () => {
    mockServer({ 'GET /api/v3/1/contacts': fail('Something went wrong.', 500) })
    await expect(listContacts()).rejects.toMatchObject({ status: 500, message: 'Something went wrong.' })
  })
})

describe('getContact', () => {
  it('gets one contact', async () => {
    const server = mockServer({ 'GET /api/v3/1/contacts/51': json(contactFixture()) })
    expect(await getContact(51)).toEqual(contactFixture())
    expect(server.requests).toHaveLength(1)
  })

  it('throws when the contact is not there', async () => {
    mockServer({ 'GET /api/v3/1/contacts/5': fail('Contact not found.', 404) })
    await expect(getContact(5)).rejects.toMatchObject({ status: 404, message: 'Contact not found.' })
  })
})

describe('createContact', () => {
  it('posts every field and records it', async () => {
    const server = mockServer({ 'POST /api/v3/1/contacts': { status: 201, body: contactFixture({ id: 88, name: 'Acme' }) } })
    const contact = await createContact({ name: ' Acme ', phone: '555-0100' })
    expect(server.requests[0].body).toEqual({ ...EMPTY, name: 'Acme', phone: '555-0100' })
    expect(contact.id).toBe(88)
    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenCalledWith('contact-create')
  })

  it('throws the refusal under the name field and records nothing', async () => {
    mockServer({ 'POST /api/v3/1/contacts': failFields({ name: 'A name or first and last name is required.' }) })
    await expect(createContact({})).rejects.toMatchObject({ status: 400, fields: { name: 'A name or first and last name is required.' } })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('updateContact', () => {
  it('puts the whole contact, so no field is emptied by the save', async () => {
    const stored = contactFixture({ phone: '555-0100', city: 'Portland', website: 'homedepot.test' })
    const server = mockServer({ 'PUT /api/v3/1/contacts/51': json({ ...stored, city: 'Bend' }) })
    const saved = await updateContact(51, { ...stored, city: ' Bend ' })
    expect(server.requests[0].body).toEqual({ ...EMPTY, name: 'Home Depot', phone: '555-0100', city: 'Bend', website: 'homedepot.test' })
    expect(saved.city).toBe('Bend')
    expect(track).toHaveBeenCalledWith('contact-update')
  })

  it('throws what the server said and records nothing', async () => {
    mockServer({ 'PUT /api/v3/1/contacts/51': failFields({ name: 'Contact name is already in use.' }) })
    await expect(updateContact(51, contactFixture())).rejects.toMatchObject({ message: 'Contact name is already in use.' })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('deleteContact', () => {
  it('deletes the contact and records it', async () => {
    const server = mockServer({ 'DELETE /api/v3/1/contacts/51': NO_CONTENT })
    await expect(deleteContact(51)).resolves.toBeUndefined()
    expect(server.requests).toHaveLength(1)
    expect(track).toHaveBeenCalledWith('contact-delete')
  })

  it('throws the server\'s reason when entries still use the contact', async () => {
    mockServer({ 'DELETE /api/v3/1/contacts/51': fail('Can not delete contact. It is in use by one or more ledger entries.') })
    await expect(deleteContact(51)).rejects.toMatchObject({ status: 400, message: 'Can not delete contact. It is in use by one or more ledger entries.' })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('archiveContact and restoreContact', () => {
  it('put a client away and bring it back, and record it', async () => {
    const server = mockServer({
      'POST /api/v3/1/contacts/51/archive': json(contactFixture({ archived_at: '2026-12-03T12:00:00Z' })),
      'POST /api/v3/1/contacts/51/restore': json(contactFixture({ archived_at: null })),
    })
    expect((await archiveContact(51)).archived_at).toBe('2026-12-03T12:00:00Z')
    expect(track).toHaveBeenLastCalledWith('client-archive')
    expect((await restoreContact(51)).archived_at).toBeNull()
    expect(track).toHaveBeenLastCalledWith('client-restore')
    expect(server.requests).toHaveLength(2)
  })

  it('throw the refusal with what is in the way, and record nothing', async () => {
    mockServer({ 'POST /api/v3/1/contacts/51/archive': { status: 409, body: { error: 'Archive its projects first.', code: 'active_projects', details: { projects: [{ id: 3, name: 'Brand guide' }] } } } })
    await expect(archiveContact(51)).rejects.toMatchObject({ status: 409, code: 'active_projects', details: { projects: [{ id: 3, name: 'Brand guide' }] } })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('findOrCreateContact', () => {
  it('adds the contact when the name is free', async () => {
    const server = mockServer({ 'POST /api/v3/1/contacts': { status: 201, body: contactFixture({ id: 88, name: 'Acme' }) } })
    expect((await findOrCreateContact({ name: 'Acme' })).id).toBe(88)
    expect(server.requests).toHaveLength(1)
    expect(track).toHaveBeenCalledWith('contact-create')
  })

  it('finds the stored company when the name is taken, by its exact name', async () => {
    const server = mockServer({
      'POST /api/v3/1/contacts': failFields({ name: 'Contact name is already in use.' }),
      'GET /api/v3/1/contacts': page([contactFixture({ id: 60, name: 'Home Depot Pro' }), contactFixture({ id: 51, name: 'Home Depot' })], { limit: 0 }),
    })
    expect((await findOrCreateContact({ name: ' Home Depot ' })).id).toBe(51)
    expect(server.calls('GET /api/v3/1/contacts')[0].query).toEqual({ page: '1', limit: '0', search: 'Home Depot' })
    expect(track).not.toHaveBeenCalled()
  })

  it('finds the stored person by first and last name, preferring the one with no company', async () => {
    const server = mockServer({
      'POST /api/v3/1/contacts': failFields({ name: 'Contact first and last name is already in use.' }),
      'GET /api/v3/1/contacts': page([
        contactFixture({ id: 70, name: '', first_name: 'Pam', last_name: 'Ortiz' }),
        contactFixture({ id: 71, name: 'Ortiz CPA', first_name: 'Sam', last_name: 'Ortiz' }),
        contactFixture({ id: 72, name: '', first_name: 'Sam', last_name: 'Ortiz' }),
      ]),
    })
    expect((await findOrCreateContact({ first_name: 'Sam', last_name: 'Ortiz' })).id).toBe(72)
    expect(server.calls('GET /api/v3/1/contacts')[0].query).toMatchObject({ search: 'Ortiz', limit: '0' })
  })

  it('throws the refusal when no stored contact matches', async () => {
    mockServer({ 'POST /api/v3/1/contacts': failFields({ name: 'Contact name is already in use.' }), 'GET /api/v3/1/contacts': page([contactFixture({ id: 60, name: 'home depot' })]) })
    await expect(findOrCreateContact({ name: 'Home Depot' })).rejects.toMatchObject({ fields: { name: 'Contact name is already in use.' } })
  })

  it('does not look anything up for another kind of failure', async () => {
    const server = mockServer({ 'POST /api/v3/1/contacts': fail('Something went wrong.', 500) })
    await expect(findOrCreateContact({ name: 'Acme' })).rejects.toMatchObject({ status: 500 })
    expect(server.requests).toHaveLength(1)
  })
})

describe('the contact hooks', () => {
  it('useContacts loads a page under a "contacts" key', async () => {
    const server = mockServer({ 'GET /api/v3/1/contacts': page([contactFixture()]) })
    const { result, client } = renderApiHook(() => useContacts({ search: 'depot', limit: 5 }))
    await waitFor(() => expect(result.current.data?.items).toHaveLength(1))
    expect(server.requests[0].query).toEqual({ page: '1', limit: '5', search: 'depot' })
    expect(client.getQueryData(['account', 1, 'contacts', 'list', { search: 'depot', limit: 5 }])).toBeDefined()
  })

  it('useContactsInfinite adds a page each time more is asked for', async () => {
    const server = mockServer({
      'GET /api/v3/1/contacts': (request) => (request.query.page === '1' ? page([contactFixture({ id: 1 })], { lastPage: false, limit: 1, total: 2 }) : page([contactFixture({ id: 2 })], { lastPage: true, limit: 1, total: 2 })),
    })
    const { result } = renderApiHook(() => useContactsInfinite({ limit: 1 }))
    await waitFor(() => expect(result.current.data?.items).toHaveLength(1))
    await act(async () => void (await result.current.fetchNextPage()))
    await waitFor(() => expect(result.current.data?.items.map((contact) => contact.id)).toEqual([1, 2]))
    expect(result.current.hasNextPage).toBe(false)
    expect(server.requests.map((request) => request.query.page)).toEqual(['1', '2'])
  })

  it('useContact waits for an id', async () => {
    const server = mockServer({ 'GET /api/v3/1/contacts/51': json(contactFixture()) })
    const { result, rerender } = renderApiHook(({ id }: { id?: number } = {}) => useContact(id))
    await Promise.resolve()
    expect(server.requests).toHaveLength(0)
    rerender({ id: 51 })
    await waitFor(() => expect(result.current.data?.name).toBe('Home Depot'))
  })
})
