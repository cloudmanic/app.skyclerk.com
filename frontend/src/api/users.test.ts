//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { track } from '../lib/analytics'
import { signInForTest } from '../test/render'
import { fail, failFields, json, mockServer, NO_CONTENT } from '../test/server'
import { renderApiHook } from './testing'
import { deleteInvite, deleteUser, inviteUser, listInvites, listUsers, useInvites, useUsers } from './users'

vi.mock('../lib/analytics', () => ({ identify: vi.fn(), resetAnalytics: vi.fn(), track: vi.fn() }))

/** An invitation as the server stores it: escaped, with `<br>` for line breaks. */
const RAW_INVITE = {
  id: 14,
  account_id: 1,
  email: 'sam@example.com',
  first_name: 'S&#233;amus',
  last_name: 'O&#39;Neil',
  message: 'Hi S&#233;amus,<br>Here are the &quot;books&quot;.<br />Thanks &amp; regards',
  created_at: '2026-12-20T10:00:00Z',
  updated_at: '2026-12-20T10:00:00Z',
  expires_at: '2027-01-19T10:00:00Z',
}

beforeEach(() => {
  vi.mocked(track).mockClear()
  signInForTest()
})

describe('listUsers', () => {
  it('gets the people of the business, with their names as typed', async () => {
    const server = mockServer({
      'GET /api/v3/1/users': json([
        { id: 7, first_name: 'Jane', last_name: 'O&#39;Brien', email: 'jane@example.com' },
        { id: 12, first_name: 'Se&#225;n', last_name: 'Wells', email: 'sean@example.com' },
      ]),
    })
    expect(await listUsers()).toEqual([
      { id: 7, first_name: 'Jane', last_name: "O'Brien", email: 'jane@example.com' },
      { id: 12, first_name: 'Seán', last_name: 'Wells', email: 'sean@example.com' },
    ])
    expect(server.requests).toHaveLength(1)
  })

  it('reads an empty answer as no one', async () => {
    mockServer({ 'GET /api/v3/1/users': json(null) })
    expect(await listUsers()).toEqual([])
  })

  it('throws what the server said', async () => {
    mockServer({ 'GET /api/v3/1/users': fail('Something went wrong.', 500) })
    await expect(listUsers()).rejects.toMatchObject({ status: 500 })
  })
})

describe('listInvites', () => {
  it('gets the waiting invitations, with names and the note as typed', async () => {
    const server = mockServer({ 'GET /api/v3/1/users/invite': json([RAW_INVITE]) })
    expect(await listInvites()).toEqual([{ ...RAW_INVITE, first_name: 'Séamus', last_name: "O'Neil", message: 'Hi Séamus,\nHere are the "books".\nThanks & regards' }])
    expect(server.requests).toHaveLength(1)
  })

  it('reads a missing note as empty and an empty answer as none', async () => {
    mockServer({ 'GET /api/v3/1/users/invite': json([{ ...RAW_INVITE, message: undefined }]) })
    expect((await listInvites())[0].message).toBe('')
    mockServer({ 'GET /api/v3/1/users/invite': json(null) })
    expect(await listInvites()).toEqual([])
  })
})

describe('inviteUser', () => {
  it('posts the person and the note, trimmed, and records it', async () => {
    const server = mockServer({ 'POST /api/v3/1/users/invite': NO_CONTENT })
    await expect(inviteUser({ first_name: ' Sam ', last_name: ' Ortiz ', email: ' sam@example.com ', message: ' Here are the books.\nThanks ' })).resolves.toBeUndefined()
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].body).toEqual({ first_name: 'Sam', last_name: 'Ortiz', email: 'sam@example.com', message: 'Here are the books.\nThanks' })
    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenCalledWith('user-invite')
  })

  it('sends an empty note when there is none', async () => {
    const server = mockServer({ 'POST /api/v3/1/users/invite': NO_CONTENT })
    await inviteUser({ first_name: 'Sam', last_name: 'Ortiz', email: 'sam@example.com' })
    expect(server.requests[0].body).toEqual({ first_name: 'Sam', last_name: 'Ortiz', email: 'sam@example.com', message: '' })
  })

  it('throws the message for each field and records nothing', async () => {
    mockServer({ 'POST /api/v3/1/users/invite': failFields({ email: 'A valid email address is required.' }) })
    await expect(inviteUser({ first_name: 'Sam', last_name: 'Ortiz', email: 'sam' })).rejects.toMatchObject({ status: 400, fields: { email: 'A valid email address is required.' } })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('deleteInvite', () => {
  it('deletes the invitation at its own address and records it', async () => {
    const server = mockServer({ 'DELETE /api/v3/1/user-invite/14': NO_CONTENT })
    await expect(deleteInvite(14)).resolves.toBeUndefined()
    expect(server.requests).toHaveLength(1)
    expect(track).toHaveBeenCalledWith('user-invite-delete')
  })

  it('throws what the server said and records nothing', async () => {
    mockServer({ 'DELETE /api/v3/1/user-invite/14': fail('Invite not found.', 404) })
    await expect(deleteInvite(14)).rejects.toMatchObject({ status: 404, message: 'Invite not found.' })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('deleteUser', () => {
  it('removes the person from the business and records it', async () => {
    const server = mockServer({ 'DELETE /api/v3/1/users/12': NO_CONTENT })
    await expect(deleteUser(12)).resolves.toBeUndefined()
    expect(server.requests).toHaveLength(1)
    expect(track).toHaveBeenCalledWith('user-delete')
  })

  it('throws what the server said and records nothing', async () => {
    mockServer({ 'DELETE /api/v3/1/users/12': fail('User not found.') })
    await expect(deleteUser(12)).rejects.toMatchObject({ message: 'User not found.' })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('the people hooks', () => {
  it('load under "users" keys, so one refresh reloads both', async () => {
    mockServer({ 'GET /api/v3/1/users': json([{ id: 7, first_name: 'Jane', last_name: 'Doe', email: 'jane@example.com' }]), 'GET /api/v3/1/users/invite': json([RAW_INVITE]) })
    const { result, client } = renderApiHook(() => ({ users: useUsers(), invites: useInvites() }))
    await waitFor(() => expect(result.current.users.data).toHaveLength(1))
    await waitFor(() => expect(result.current.invites.data?.[0].first_name).toBe('Séamus'))
    expect(client.getQueryData(['account', 1, 'users', 'list'])).toBeDefined()
    expect(client.getQueryData(['account', 1, 'users', 'invites'])).toBeDefined()
  })
})
