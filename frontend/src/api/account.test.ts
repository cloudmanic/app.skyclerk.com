//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { track } from '../lib/analytics'
import { signInForTest, TEST_ACCOUNT } from '../test/render'
import { fail, failFields, json, mockServer, NO_CONTENT } from '../test/server'
import { clearAccount, createAccount, deleteAccount, getAccount, starAccount, updateAccount, useAccountDetails } from './account'
import { renderApiHook } from './testing'

vi.mock('../lib/analytics', () => ({ identify: vi.fn(), resetAnalytics: vi.fn(), track: vi.fn() }))

beforeEach(() => {
  vi.mocked(track).mockClear()
  signInForTest()
})

describe('getAccount', () => {
  it('gets the open business', async () => {
    const server = mockServer({ 'GET /api/v3/1/account': json(TEST_ACCOUNT) })
    expect(await getAccount()).toEqual(TEST_ACCOUNT)
    expect(server.requests).toHaveLength(1)
  })

  it('throws what the server said', async () => {
    mockServer({ 'GET /api/v3/1/account': fail('Account not found.', 404) })
    await expect(getAccount()).rejects.toMatchObject({ status: 404, message: 'Account not found.' })
  })
})

describe('updateAccount', () => {
  it('puts all four values, because the server overwrites every one of them', async () => {
    const server = mockServer({ 'PUT /api/v3/1/account': json({ ...TEST_ACCOUNT, name: 'Matthews Woodworks LLC' }) })
    const saved = await updateAccount(TEST_ACCOUNT, { name: ' Matthews Woodworks LLC ' })
    expect(server.requests[0].body).toEqual({ name: 'Matthews Woodworks LLC', locale: TEST_ACCOUNT.locale, currency: TEST_ACCOUNT.currency, owner_id: TEST_ACCOUNT.owner_id })
    expect(saved.name).toBe('Matthews Woodworks LLC')
  })

  it('records the change', async () => {
    mockServer({ 'PUT /api/v3/1/account': json(TEST_ACCOUNT) })
    await updateAccount(TEST_ACCOUNT, { currency: 'EUR' })
    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenCalledWith('account-update')
  })

  it('changes the currency and the locale and keeps the rest', async () => {
    const server = mockServer({ 'PUT /api/v3/1/account': json(TEST_ACCOUNT) })
    await updateAccount(TEST_ACCOUNT, { currency: 'EUR', locale: 'de-DE' })
    expect(server.requests[0].body).toEqual({ name: TEST_ACCOUNT.name, locale: 'de-DE', currency: 'EUR', owner_id: TEST_ACCOUNT.owner_id })
  })

  it('hands the business to another member, with the id as a number', async () => {
    const server = mockServer({ 'PUT /api/v3/1/account': json({ ...TEST_ACCOUNT, owner_id: 12 }) })
    await updateAccount(TEST_ACCOUNT, { owner_id: '12' as unknown as number })
    expect(server.requests[0].body).toMatchObject({ name: TEST_ACCOUNT.name, owner_id: 12 })
  })

  it('throws the message for each field and records nothing', async () => {
    mockServer({ 'PUT /api/v3/1/account': failFields({ name: 'The name field is required.' }) })
    await expect(updateAccount(TEST_ACCOUNT, { name: '' })).rejects.toMatchObject({ status: 400, fields: { name: 'The name field is required.' } })
    expect(track).not.toHaveBeenCalled()
  })

  it('throws when someone who is not the owner tries', async () => {
    mockServer({ 'PUT /api/v3/1/account': fail('Must be the account owner to do this action.') })
    await expect(updateAccount(TEST_ACCOUNT, { name: 'Mine now' })).rejects.toMatchObject({ message: 'Must be the account owner to do this action.' })
  })
})

describe('clearAccount', () => {
  it('posts an empty body and records it', async () => {
    const server = mockServer({ 'POST /api/v3/1/account/clear': NO_CONTENT })
    await expect(clearAccount()).resolves.toBeUndefined()
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].body).toEqual({})
    expect(track).toHaveBeenCalledWith('account-clear')
  })

  it('throws what the server said and records nothing', async () => {
    mockServer({ 'POST /api/v3/1/account/clear': fail('Must be the account owner to do this action.') })
    await expect(clearAccount()).rejects.toMatchObject({ status: 400 })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('deleteAccount', () => {
  it('returns the businesses the person still has', async () => {
    const other = { id: 2, name: 'Second Account LLC', owner_id: 7, locale: 'en-US', currency: 'USD', starred: false }
    const server = mockServer({ 'POST /api/v3/1/account/delete': json([other]) })
    expect(await deleteAccount()).toEqual([other])
    expect(server.requests[0].body).toEqual({})
    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenCalledWith('account-delete')
  })

  it.each([[null], [[]]])('returns none when the last business went: %j', async (answer) => {
    mockServer({ 'POST /api/v3/1/account/delete': json(answer) })
    expect(await deleteAccount()).toEqual([])
  })

  it('throws what the server said and records nothing', async () => {
    mockServer({ 'POST /api/v3/1/account/delete': fail('Must be the account owner to do this action.') })
    await expect(deleteAccount()).rejects.toMatchObject({ message: 'Must be the account owner to do this action.' })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('starAccount', () => {
  it('turns the star on and returns the business as the server holds it', async () => {
    const starred = { ...TEST_ACCOUNT, starred: true }
    const server = mockServer({ 'PUT /api/v3/1/account/star': json(starred) })
    expect(await starAccount(1, true)).toEqual(starred)
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].body).toEqual({ starred: true })
    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenCalledWith('account-star', { starredAccountId: 1, starred: true })
  })

  it('turns the star off', async () => {
    const server = mockServer({ 'PUT /api/v3/1/account/star': json(TEST_ACCOUNT) })
    expect(await starAccount(1, false)).toEqual(TEST_ACCOUNT)
    expect(server.requests[0].body).toEqual({ starred: false })
  })

  it('stars a business that is not the open one, at that business’s address', async () => {
    const other = { id: 2, name: 'Second Account LLC', owner_id: 7, locale: 'en-US', currency: 'USD', starred: true }
    const server = mockServer({ 'PUT /api/v3/2/account/star': json(other) })
    expect(await starAccount(2, true)).toEqual(other)
    expect(server.calls('PUT /api/v3/2/account/star')).toHaveLength(1)
    expect(track).toHaveBeenCalledWith('account-star', { starredAccountId: 2, starred: true })
  })

  it('throws what the server said and records nothing', async () => {
    mockServer({ 'PUT /api/v3/1/account/star': fail('Account not found.') })
    await expect(starAccount(1, true)).rejects.toMatchObject({ status: 400, message: 'Account not found.' })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('createAccount', () => {
  it('posts the name and returns the new business', async () => {
    const created = { id: 9, name: 'Side Project', owner_id: 7, locale: 'en-US', currency: 'USD', starred: false }
    const server = mockServer({ 'POST /api/v3/1/account/new': { status: 201, body: created } })
    expect(await createAccount(' Side Project ')).toEqual(created)
    expect(server.requests[0].body).toEqual({ name: 'Side Project' })
  })

  it('records it under the new business, not the open one', async () => {
    mockServer({ 'POST /api/v3/1/account/new': { status: 201, body: { id: 9, name: 'Side Project', owner_id: 7, locale: 'en-US', currency: 'USD', starred: false } } })
    await createAccount('Side Project')
    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenCalledWith('account-new', { accountId: 9 })
  })

  it('throws the message for the name and records nothing', async () => {
    mockServer({ 'POST /api/v3/1/account/new': failFields({ name: 'The name field is required.' }) })
    await expect(createAccount('')).rejects.toMatchObject({ fields: { name: 'The name field is required.' } })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('useAccountDetails', () => {
  it('loads the business under an "account" key', async () => {
    mockServer({ 'GET /api/v3/1/account': json(TEST_ACCOUNT) })
    const { result, client } = renderApiHook(() => useAccountDetails())
    await waitFor(() => expect(result.current.data).toEqual(TEST_ACCOUNT))
    expect(client.getQueryData(['account', 1, 'account', 'details'])).toEqual(TEST_ACCOUNT)
  })
})
