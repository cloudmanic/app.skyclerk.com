//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { ApiError } from '../../lib/api'
import { config } from '../../lib/config'
import { getSession } from '../../lib/session'
import { fail, json, mockServer, NO_CONTENT } from '../../test/server'
import { fetchRegistrationConfig, forgotPassword, login, register, resetPassword } from './api'

describe('login', () => {
  it('sends the trimmed email and stores the sign-in', async () => {
    const server = mockServer({ 'POST /oauth/token': json({ access_token: 'tok-1', user_id: 42, token_type: 'bearer' }) })
    await login(' jane@example.com ', 'secret-1')
    expect(server.calls('POST /oauth/token')[0].body).toEqual({ username: 'jane@example.com', password: 'secret-1', client_id: config.clientId, grant_type: 'password' })
    expect(getSession()).toMatchObject({ token: 'tok-1', userId: 42, email: 'jane@example.com' })
  })

  it('stores nothing when the server refuses', async () => {
    mockServer({ 'POST /oauth/token': fail('Sorry, we could not find your account.') })
    await expect(login('jane@example.com', 'wrong')).rejects.toThrow('Sorry, we could not find your account.')
    expect(getSession().token).toBeNull()
  })
})

describe('forgotPassword', () => {
  it('posts the trimmed email to the top of the server', async () => {
    const server = mockServer({ 'POST /forgot-password': NO_CONTENT })
    await expect(forgotPassword(' jane@example.com ')).resolves.toBeUndefined()
    expect(server.calls('POST /forgot-password')[0].body).toEqual({ email: 'jane@example.com' })
  })

  it('throws what the server said', async () => {
    mockServer({ 'POST /forgot-password': fail('Sorry, we could not find your account.') })
    await expect(forgotPassword('nobody@example.com')).rejects.toThrow('Sorry, we could not find your account.')
  })
})

describe('resetPassword', () => {
  it('posts the code and the new password', async () => {
    const server = mockServer({ 'POST /reset-password': NO_CONTENT })
    await expect(resetPassword('Ab3-code', 'new-secret')).resolves.toBeUndefined()
    expect(server.calls('POST /reset-password')[0].body).toEqual({ hash: 'Ab3-code', password: 'new-secret' })
  })

  it('throws what the server said', async () => {
    mockServer({ 'POST /reset-password': fail('Sorry, It seems your reset token has expired.') })
    await expect(resetPassword('old', 'new-secret')).rejects.toThrow('Sorry, It seems your reset token has expired.')
  })
})

describe('fetchRegistrationConfig', () => {
  it('returns the public key of the security check', async () => {
    mockServer({ 'GET /registration-config': json({ site_key: '0x4AAAA-key' }) })
    await expect(fetchRegistrationConfig()).resolves.toBe('0x4AAAA-key')
  })

  it('throws what the server said when sign-up is not set up', async () => {
    mockServer({ 'GET /registration-config': fail('Registration is temporarily unavailable. Please try again later.', 503) })
    await expect(fetchRegistrationConfig()).rejects.toMatchObject({ status: 503, message: 'Registration is temporarily unavailable. Please try again later.' })
  })

  it('treats an answer without a key as sign-up being unavailable', async () => {
    mockServer({ 'GET /registration-config': json({}) })
    await expect(fetchRegistrationConfig()).rejects.toBeInstanceOf(ApiError)
  })
})

describe('register', () => {
  const values = { first: 'Jane', last: 'Baker', email: 'jane@example.com', password: 'secret-1', company: 'Hilltop Bakery', inviteToken: '', turnstileToken: 'ts-1' }

  it('posts the body the server reads and returns the sign-in', async () => {
    const server = mockServer({ 'POST /register': json({ user_id: 7, access_token: 'tok-9', account_id: 33 }) })
    await expect(register(values)).resolves.toEqual({ user_id: 7, access_token: 'tok-9', account_id: 33 })
    expect(server.calls('POST /register')[0].body).toEqual({
      client_id: config.clientId,
      password: 'secret-1',
      email: 'jane@example.com',
      first: 'Jane',
      last: 'Baker',
      company: 'Hilltop Bakery',
      token: '',
      turnstile_token: 'ts-1',
    })
    // The caller decides what to do with the sign-in, so nothing is stored here.
    expect(getSession().token).toBeNull()
  })

  it('sends the invite code as `token`', async () => {
    const server = mockServer({ 'POST /register': json({ user_id: 7, access_token: 'tok-9', account_id: 33 }) })
    await register({ ...values, company: '', inviteToken: 'invite-36' })
    expect(server.calls('POST /register')[0].body).toMatchObject({ token: 'invite-36', company: '' })
  })

  it('throws what the server said', async () => {
    mockServer({ 'POST /register': fail('Looks like you already have an account.') })
    await expect(register(values)).rejects.toThrow('Looks like you already have an account.')
  })
})
