//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { track } from '../lib/analytics'
import { signInForTest } from '../test/render'
import { failFields, json, mockServer, NO_CONTENT } from '../test/server'
import { createClientPerson, deleteClientPerson, listClientPeople, updateClientPerson, useClientPeople } from './client-people'
import { renderApiHook } from './testing'
import type { ClientPerson } from './types'

vi.mock('../lib/analytics', () => ({ identify: vi.fn(), resetAnalytics: vi.fn(), track: vi.fn() }))

const LIST = 'GET /api/v3/1/contacts/12/people'
const LEO: ClientPerson = { id: 7, contact_id: 12, first_name: 'Leo', last_name: 'Park', email: 'leo@example.com', title: 'Accounts', phone: '555-0100', invoice_to: true, client_uuid: null }

/** The body the server must get for Leo. */
const LEO_BODY = { first_name: 'Leo', last_name: 'Park', email: 'leo@example.com', title: 'Accounts', phone: '555-0100', invoice_to: true }

beforeEach(() => {
  vi.mocked(track).mockClear()
  signInForTest()
})

describe('listClientPeople', () => {
  it('asks for more people than a client can have', async () => {
    const server = mockServer({ [LIST]: json([LEO]) })
    expect(await listClientPeople(12)).toEqual([LEO])
    expect(server.requests[0].query).toEqual({ limit: '500' })
  })

  it('reads nothing as nobody', async () => {
    mockServer({ [LIST]: json(null) })
    expect(await listClientPeople(12)).toEqual([])
  })
})

describe('createClientPerson', () => {
  it('sends the whole person, trimmed, with the id that keeps a second try from making two', async () => {
    const server = mockServer({ 'POST /api/v3/1/contacts/12/people': { status: 201, body: LEO } })
    expect(await createClientPerson(12, { ...LEO, first_name: ' Leo ', email: ' leo@example.com ' }, 'abc-1')).toEqual(LEO)
    expect(server.requests[0].body).toEqual({ ...LEO_BODY, client_uuid: 'abc-1' })
    expect(track).toHaveBeenCalledExactlyOnceWith('client-person-create')
  })

  it('throws what the server said and records nothing', async () => {
    mockServer({ 'POST /api/v3/1/contacts/12/people': failFields({ email: 'Somebody at this client already has this email.' }) })
    await expect(createClientPerson(12, LEO, 'abc-1')).rejects.toMatchObject({ fields: { email: 'Somebody at this client already has this email.' } })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('updateClientPerson', () => {
  it('sends the whole person, the phone number too', async () => {
    const server = mockServer({ 'PUT /api/v3/1/client-people/7': json({ ...LEO, title: 'Owner' }) })
    expect((await updateClientPerson(7, { ...LEO, title: 'Owner' })).title).toBe('Owner')
    expect(server.requests[0].body).toEqual({ ...LEO_BODY, title: 'Owner' })
    expect(track).toHaveBeenCalledExactlyOnceWith('client-person-update')
  })
})

describe('deleteClientPerson', () => {
  it('removes the person and records it', async () => {
    const server = mockServer({ 'DELETE /api/v3/1/client-people/7': NO_CONTENT })
    await expect(deleteClientPerson(7)).resolves.toBeUndefined()
    expect(server.requests).toHaveLength(1)
    expect(track).toHaveBeenCalledExactlyOnceWith('client-person-delete')
  })
})

describe('useClientPeople', () => {
  it('loads the people under a "contacts" key, once the client is known', async () => {
    const server = mockServer({ [LIST]: json([LEO]) })
    let id: number | undefined
    const { result, rerender, client } = renderApiHook(() => useClientPeople(id))
    await Promise.resolve()
    expect(server.requests).toHaveLength(0)
    id = 12
    rerender()
    await waitFor(() => expect(result.current.data).toEqual([LEO]))
    expect(client.getQueryData(['account', 1, 'contacts', 'people', 12])).toEqual([LEO])
  })

  it('can be told to wait', async () => {
    const server = mockServer({ [LIST]: json([LEO]) })
    renderApiHook(() => useClientPeople(12, { enabled: false }))
    await Promise.resolve()
    expect(server.requests).toHaveLength(0)
  })
})
