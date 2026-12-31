//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { beforeEach, describe, expect, it } from 'vitest'
import { getSession, signOut } from '../lib/session'
import { signInForTest } from '../test/render'
import { fail, mockServer, NO_CONTENT } from '../test/server'
import { changePassword, serverLogout, updateProfile } from './me'

beforeEach(() => {
  signInForTest()
})

describe('updateProfile', () => {
  it('puts the name and email, trimmed, under the open business', async () => {
    const server = mockServer({ 'PUT /api/v3/1/me': NO_CONTENT })
    await expect(updateProfile({ first_name: ' Jane ', last_name: ' Doe ', email: ' jane@example.com ' })).resolves.toBeUndefined()
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].body).toEqual({ first_name: 'Jane', last_name: 'Doe', email: 'jane@example.com' })
    expect(server.requests[0].headers.Authorization).toBe('Bearer test-token')
  })

  it('remembers a changed email for the sign-in form, and keeps the sign-in', async () => {
    mockServer({ 'PUT /api/v3/1/me': NO_CONTENT })
    await updateProfile({ first_name: 'Jane', last_name: 'Doe', email: 'jane@newmail.test' })
    expect(getSession()).toEqual({ token: 'test-token', userId: 7, accountId: 1, email: 'jane@newmail.test' })
  })

  it('throws the one message the server gives and keeps the old email', async () => {
    mockServer({ 'PUT /api/v3/1/me': fail('Email address is already in use.') })
    await expect(updateProfile({ first_name: 'Jane', last_name: 'Doe', email: 'taken@example.com' })).rejects.toMatchObject({ status: 400, message: 'Email address is already in use.', fields: {} })
    expect(getSession().email).toBe('jane@example.com')
  })
})

describe('changePassword', () => {
  it('posts the current password and the new one twice', async () => {
    const server = mockServer({ 'POST /api/v3/1/me/change-password': NO_CONTENT })
    await expect(changePassword({ current: 'old-pass', password: 'new-pass-1', confirm: 'new-pass-1' })).resolves.toBeUndefined()
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].body).toEqual({ current: 'old-pass', password: 'new-pass-1', confirm: 'new-pass-1' })
  })

  it('does not trim a password', async () => {
    const server = mockServer({ 'POST /api/v3/1/me/change-password': NO_CONTENT })
    await changePassword({ current: ' old ', password: ' new pass ', confirm: ' new pass ' })
    expect(server.requests[0].body).toEqual({ current: ' old ', password: ' new pass ', confirm: ' new pass ' })
  })

  it('throws the one message the server gives, which names no field', async () => {
    mockServer({ 'POST /api/v3/1/me/change-password': fail('Your current password is not correct.') })
    await expect(changePassword({ current: 'wrong', password: 'new-pass-1', confirm: 'new-pass-1' })).rejects.toMatchObject({
      status: 400,
      message: 'Your current password is not correct.',
      fields: {},
    })
  })
})

describe('serverLogout', () => {
  it('tells the top of the server which sign-in to forget', async () => {
    const server = mockServer({ 'GET /oauth/logout': NO_CONTENT })
    await expect(serverLogout()).resolves.toBeUndefined()
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].path).toBe('/oauth/logout')
    expect(server.requests[0].query).toEqual({ access_token: 'test-token' })
  })

  it('takes a token for a session that has been cleared already', async () => {
    const server = mockServer({ 'GET /oauth/logout': NO_CONTENT })
    signOut()
    await serverLogout('old-token')
    expect(server.requests[0].query).toEqual({ access_token: 'old-token' })
  })

  it('asks for nothing when no one is signed in', async () => {
    const server = mockServer()
    signOut()
    await expect(serverLogout()).resolves.toBeUndefined()
    expect(server.requests).toHaveLength(0)
  })

  it('never throws, whether the server refuses or cannot be reached', async () => {
    mockServer({ 'GET /oauth/logout': fail('Something went wrong.', 500) })
    await expect(serverLogout()).resolves.toBeUndefined()
    mockServer({
      'GET /oauth/logout': () => {
        throw new TypeError('Failed to fetch')
      },
    })
    await expect(serverLogout()).resolves.toBeUndefined()
  })
})
