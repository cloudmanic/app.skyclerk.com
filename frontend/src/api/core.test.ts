//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { identify, resetAnalytics } from '../lib/analytics'
import { getSession, setAccountId, signOut } from '../lib/session'
import { signInForTest, TEST_ACCOUNT, TEST_ME } from '../test/render'
import { fail, json, mockServer } from '../test/server'
import { accountKey, fetchMe, logout, switchAccount, useAccount, useMe, useRefresh, useRefreshMe } from './core'
import { renderApiHook } from './testing'

vi.mock('../lib/analytics', () => ({ identify: vi.fn(), resetAnalytics: vi.fn(), track: vi.fn() }))

const SECOND_ACCOUNT = { id: 2, name: 'Second Account LLC', owner_id: 12, locale: 'en-GB', currency: 'GBP' }

beforeEach(() => {
  vi.mocked(identify).mockClear()
  vi.mocked(resetAnalytics).mockClear()
})

describe('accountKey', () => {
  it('starts every key with the open business', () => {
    signInForTest()
    expect(accountKey('ledger', 'list', { page: 2 })).toEqual(['account', 1, 'ledger', 'list', { page: 2 }])
    expect(accountKey()).toEqual(['account', 1])
  })

  it('follows the business that is open now', () => {
    signInForTest()
    setAccountId(2)
    expect(accountKey('ledger')).toEqual(['account', 2, 'ledger'])
    signOut()
    expect(accountKey('ledger')).toEqual(['account', null, 'ledger'])
  })
})

describe('fetchMe', () => {
  it('asks the top of the server with the sign-in, and shows names as typed', async () => {
    signInForTest()
    const server = mockServer({ 'GET /oauth/me': json({ ...TEST_ME, first_name: 'Se&#225;n', last_name: 'O&#39;Brien', last_activity: '2026-11-02T17:21:09Z' }) })
    const me = await fetchMe()
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].headers.Authorization).toBe('Bearer test-token')
    expect(me.first_name).toBe('Seán')
    expect(me.last_name).toBe("O'Brien")
    expect(me.accounts).toEqual([TEST_ACCOUNT])
  })

  it('reads a missing list of businesses as none', async () => {
    signInForTest()
    mockServer({ 'GET /oauth/me': json({ ...TEST_ME, accounts: null }) })
    expect((await fetchMe()).accounts).toEqual([])
  })

  it('tells analytics who is signed in, with the clean names', async () => {
    signInForTest()
    mockServer({ 'GET /oauth/me': json({ ...TEST_ME, last_name: 'O&#39;Brien' }) })
    await fetchMe()
    expect(identify).toHaveBeenCalledTimes(1)
    expect(vi.mocked(identify).mock.calls[0][0]).toMatchObject({ id: 7, first_name: 'Jane', last_name: "O'Brien", email: 'jane@example.com' })
  })

  it('throws what the server said', async () => {
    signInForTest()
    mockServer({ 'GET /oauth/me': fail('User not found.') })
    await expect(fetchMe()).rejects.toMatchObject({ status: 400, message: 'User not found.' })
    expect(identify).not.toHaveBeenCalled()
  })
})

describe('useMe', () => {
  it('loads the signed-in person once, under their own key', async () => {
    const server = mockServer({ 'GET /oauth/me': json(TEST_ME) })
    const { result, client } = renderApiHook(() => useMe())
    await waitFor(() => expect(result.current.data?.email).toBe('jane@example.com'))
    expect(client.getQueryData(['me', 7])).toMatchObject({ id: 7 })
    expect(server.requests).toHaveLength(1)
  })

  it('asks for nothing when no one is signed in', async () => {
    const server = mockServer()
    const { result } = renderApiHook(() => useMe(), { signedIn: false })
    await Promise.resolve()
    expect(result.current.fetchStatus).toBe('idle')
    expect(server.requests).toHaveLength(0)
  })
})

describe('useAccount', () => {
  it('gives the open business and says the person owns it', async () => {
    mockServer({ 'GET /oauth/me': json({ ...TEST_ME, accounts: [TEST_ACCOUNT, SECOND_ACCOUNT] }) })
    const { result } = renderApiHook(() => useAccount())
    expect(result.current).toEqual({ me: undefined, account: undefined, accounts: [], isOwner: false })
    await waitFor(() => expect(result.current.account).toEqual(TEST_ACCOUNT))
    expect(result.current.accounts).toHaveLength(2)
    expect(result.current.isOwner).toBe(true)
    expect(result.current.me?.id).toBe(7)
  })

  it('follows a switch to a business the person does not own', async () => {
    mockServer({ 'GET /oauth/me': json({ ...TEST_ME, accounts: [TEST_ACCOUNT, SECOND_ACCOUNT] }) })
    const { result } = renderApiHook(() => useAccount())
    await waitFor(() => expect(result.current.account?.id).toBe(1))
    act(() => switchAccount(2))
    await waitFor(() => expect(result.current.account).toEqual(SECOND_ACCOUNT))
    expect(result.current.isOwner).toBe(false)
  })

  it('has no business when the open one is not among the person\'s own', async () => {
    mockServer({ 'GET /oauth/me': json(TEST_ME) })
    const { result } = renderApiHook(() => useAccount())
    act(() => setAccountId(99))
    await waitFor(() => expect(result.current.me).toBeDefined())
    expect(result.current.account).toBeUndefined()
    expect(result.current.isOwner).toBe(false)
  })
})

describe('useRefresh', () => {
  /** Fills the cache with data of two businesses and of the person, and says which of it is marked old. */
  function seed(client: ReturnType<typeof renderApiHook>['client']) {
    const keys = { ledger: ['account', 1, 'ledger', 'list', {}], contacts: ['account', 1, 'contacts', 'list'], other: ['account', 2, 'ledger', 'list', {}], me: ['me', 7] }
    Object.values(keys).forEach((key) => client.setQueryData(key, 'data'))
    return () => Object.fromEntries(Object.entries(keys).map(([name, key]) => [name, client.getQueryState(key)?.isInvalidated]))
  }

  it('marks all of the open business\'s data as old, and nothing else', async () => {
    const { result, client } = renderApiHook(() => useRefresh())
    const old = seed(client)
    await act(() => result.current())
    expect(old()).toEqual({ ledger: true, contacts: true, other: false, me: false })
  })

  it('marks only one kind of data when told which', async () => {
    const { result, client } = renderApiHook(() => useRefresh())
    const old = seed(client)
    await act(() => result.current('ledger'))
    expect(old()).toEqual({ ledger: true, contacts: false, other: false, me: false })
  })

  it('reaches the business that is open at the time of the call', async () => {
    const { result, client } = renderApiHook(() => useRefresh())
    const old = seed(client)
    act(() => setAccountId(2))
    await act(() => result.current())
    expect(old()).toEqual({ ledger: false, contacts: false, other: true, me: false })
  })
})

describe('useRefreshMe', () => {
  it('marks the signed-in person as old, and no business data', async () => {
    const { result, client } = renderApiHook(() => useRefreshMe())
    client.setQueryData(['me', 7], TEST_ME)
    client.setQueryData(['account', 1, 'ledger'], 'data')
    await act(() => result.current())
    expect(client.getQueryState(['me', 7])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['account', 1, 'ledger'])?.isInvalidated).toBe(false)
  })

  it('makes a screen that shows the person load them again', async () => {
    const server = mockServer({ 'GET /oauth/me': json(TEST_ME) })
    const { result } = renderApiHook(() => ({ me: useMe(), refreshMe: useRefreshMe() }))
    await waitFor(() => expect(result.current.me.data?.first_name).toBe('Jane'))
    server.on({ 'GET /oauth/me': json({ ...TEST_ME, first_name: 'Janet' }) })
    await act(() => result.current.refreshMe())
    await waitFor(() => expect(result.current.me.data?.first_name).toBe('Janet'))
  })
})

describe('switchAccount', () => {
  it('opens another business', () => {
    signInForTest()
    switchAccount(2)
    expect(getSession().accountId).toBe(2)
  })
})

describe('logout', () => {
  it('forgets the sign-in, drops what was loaded and resets analytics', () => {
    const { client } = renderApiHook(() => null)
    client.setQueryData(['me', 7], TEST_ME)
    client.setQueryData(['account', 1, 'ledger'], 'data')
    logout(client)
    expect(getSession().token).toBeNull()
    expect(getSession().accountId).toBeNull()
    expect(getSession().email).toBe('jane@example.com')
    expect(client.getQueryCache().getAll()).toHaveLength(0)
    expect(resetAnalytics).toHaveBeenCalledTimes(1)
  })
})
