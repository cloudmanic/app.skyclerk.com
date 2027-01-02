//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { track } from '../lib/analytics'
import { signInForTest, TEST_ACCOUNT, TEST_ME } from '../test/render'
import { fail, failFields, json, mockServer, type SeenRequest } from '../test/server'
import { archiveMember, listMembers, restoreMember, saveMember, useKeepMember, useMembers, useRole, type Member } from './members'
import { memberFixture, renderApiHook } from './testing'

vi.mock('../lib/analytics', () => ({ identify: vi.fn(), resetAnalytics: vi.fn(), track: vi.fn() }))

const MEMBERS = 'GET /api/v3/1/members'
const PUT = 'PUT /api/v3/1/members/13'

/** Somebody with a role and both rates. The id of the member is not the id of the user. */
const SAM = memberFixture({ id: 13, user_id: 8, name: 'Sam Ortiz', role: 'admin', default_rate_cents: 8000, cost_rate_cents: 4500, is_me: false })

/** The signed-in person in a business that somebody else owns. */
const GUEST = { 'GET /oauth/me': json({ ...TEST_ME, accounts: [{ ...TEST_ACCOUNT, owner_id: 8 }] }) }

describe('useMembers', () => {
  it('asks for everybody who is in the business', async () => {
    const server = mockServer({ [MEMBERS]: json([memberFixture(), memberFixture({ id: 13, user_id: 8, name: 'Sam Ortiz', role: 'owner', is_me: false })]) })
    const { result } = renderApiHook(() => useMembers())
    await waitFor(() => expect(result.current.data?.map((member) => member.name)).toEqual(['Jane Baker', 'Sam Ortiz']))
    expect(server.calls(MEMBERS)[0].query).toEqual({ status: 'active', limit: '500' })
  })

  it('can ask for the people who left, and reads an empty answer as nobody', async () => {
    const server = mockServer({ [MEMBERS]: json(null) })
    const { result } = renderApiHook(() => useMembers('archived'))
    await waitFor(() => expect(result.current.data).toEqual([]))
    expect(server.calls(MEMBERS)[0].query.status).toBe('archived')
  })
})

describe('listMembers', () => {
  it('shows names as they were typed', async () => {
    signInForTest()
    mockServer({ [MEMBERS]: json([memberFixture({ name: 'Ann &amp; Se&#225;n O&#39;Brien', first_name: 'Ann &amp; Se&#225;n', last_name: 'O&#39;Brien' })]) })
    expect((await listMembers())[0]).toMatchObject({ name: "Ann & Seán O'Brien", first_name: 'Ann & Seán', last_name: "O'Brien" })
  })
})

describe('a change to a person', () => {
  beforeEach(() => {
    vi.mocked(track).mockClear()
    signInForTest()
  })

  /** A server that has these people and answers a save with what was sent. */
  function serverWith(people: Member[]) {
    return mockServer({ [MEMBERS]: json(people), [PUT]: (request: SeenRequest) => json({ ...SAM, ...(request.body as object), name: 'Sam &amp; Co' }) })
  }

  it('sends all four fields, and the three that did not change as the server has them now', async () => {
    const server = serverWith([memberFixture({ id: 8, user_id: 13 }), SAM])
    const saved = await saveMember(13, { default_rate_cents: 12050 })
    expect(server.calls(MEMBERS)[0].query).toEqual({ status: 'all', limit: '500' })
    expect(server.calls(PUT)).toHaveLength(1)
    expect(server.calls(PUT)[0].body).toEqual({ role: 'admin', default_rate_cents: 12050, cost_rate_cents: 4500, archived: false })
    expect(saved.name).toBe('Sam & Co')
    expect(track).toHaveBeenCalledWith('member-update')
  })

  it('keeps somebody archived when only their rate is saved', async () => {
    const server = serverWith([{ ...SAM, archived_at: '2026-11-14T12:00:00Z' }])
    await saveMember(13, { cost_rate_cents: 0 })
    expect(server.calls(PUT)[0].body).toEqual({ role: 'admin', default_rate_cents: 8000, cost_rate_cents: 0, archived: true })
  })

  it('archives and restores with the role and the rates as they are', async () => {
    const server = serverWith([SAM])
    await archiveMember(13)
    expect(server.calls(PUT)[0].body).toEqual({ role: 'admin', default_rate_cents: 8000, cost_rate_cents: 4500, archived: true })
    expect(track).toHaveBeenLastCalledWith('member-archive')
    server.on({ [MEMBERS]: json([{ ...SAM, archived_at: '2026-11-14T12:00:00Z' }]) })
    await restoreMember(13)
    expect(server.calls(PUT)[1].body).toEqual({ role: 'admin', default_rate_cents: 8000, cost_rate_cents: 4500, archived: false })
    expect(track).toHaveBeenLastCalledWith('member-restore')
  })

  it('saves nothing for somebody the server does not have', async () => {
    const server = serverWith([memberFixture({ id: 8, user_id: 13 })])
    await expect(saveMember(13, { default_rate_cents: 100 })).rejects.toMatchObject({ status: 404, message: 'We could not find this person any more.' })
    expect(server.calls(PUT)).toHaveLength(0)
    expect(track).not.toHaveBeenCalled()
  })

  it('throws the message for a field and records nothing', async () => {
    const server = serverWith([SAM])
    server.on({ [PUT]: failFields({ default_rate_cents: 'The rate must be between 0 and 1,000,000.00.' }) })
    await expect(saveMember(13, { default_rate_cents: 999_999_999 })).rejects.toMatchObject({ fields: { default_rate_cents: 'The rate must be between 0 and 1,000,000.00.' } })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('useKeepMember', () => {
  it('shows the reply in the list of everybody at once, then loads the people again', async () => {
    const server = mockServer({ [MEMBERS]: json([memberFixture(), SAM]) })
    const { result, client } = renderApiHook(() => ({ keep: useKeepMember(), all: useMembers('all') }))
    await waitFor(() => expect(result.current.all.data).toHaveLength(2))
    client.setQueryData(['account', 1, 'users', 'list'], [])

    let answer: (reply: ReturnType<typeof json>) => void = () => {}
    server.on({ [MEMBERS]: () => new Promise((resolve) => (answer = resolve)) })
    await result.current.keep(Promise.resolve({ ...SAM, default_rate_cents: 9000 }))
    await waitFor(() => expect(result.current.all.data?.map((member) => member.default_rate_cents)).toEqual([null, 9000]))
    expect(client.getQueryState(['account', 1, 'users', 'list'])?.isInvalidated).toBe(true)
    await waitFor(() => expect(server.calls(MEMBERS)).toHaveLength(2))
    answer(json([memberFixture(), { ...SAM, default_rate_cents: 9100 }]))
    await waitFor(() => expect(result.current.all.data?.[1].default_rate_cents).toBe(9100))
  })

  it('leaves the list alone when the change fails', async () => {
    const server = mockServer({ [MEMBERS]: json([SAM]) })
    const { result } = renderApiHook(() => ({ keep: useKeepMember(), all: useMembers('all') }))
    await waitFor(() => expect(result.current.all.data).toHaveLength(1))
    await expect(result.current.keep(Promise.reject(new Error('no')))).rejects.toThrow('no')
    expect(result.current.all.data).toEqual([SAM])
    expect(server.calls(MEMBERS)).toHaveLength(1)
  })
})

describe('useRole', () => {
  it('knows the owner from the business, without the list of people', async () => {
    const server = mockServer({ 'GET /oauth/me': json(TEST_ME) })
    const { result } = renderApiHook(() => useRole())
    await waitFor(() => expect(result.current).toEqual({ role: 'owner', canManage: true, isLoading: false }))
    expect(server.calls(MEMBERS)).toHaveLength(0)
  })

  it.each([
    ['admin', true],
    ['member', false],
  ] as const)('finds that the signed-in person is an %s in the list', async (role, canManage) => {
    mockServer({ ...GUEST, [MEMBERS]: json([memberFixture({ id: 13, user_id: 8, role: 'owner', is_me: false }), memberFixture({ role })]) })
    const { result } = renderApiHook(() => useRole())
    await waitFor(() => expect(result.current).toEqual({ role, canManage, isLoading: false }))
  })

  it('allows nothing while it waits, for the person and then for the list', async () => {
    let answer: (reply: ReturnType<typeof json>) => void = () => {}
    const server = mockServer({ ...GUEST, [MEMBERS]: () => new Promise((resolve) => (answer = resolve)) })
    const { result } = renderApiHook(() => useRole())
    expect(result.current).toEqual({ role: null, canManage: false, isLoading: true })
    await waitFor(() => expect(server.calls(MEMBERS)).toHaveLength(1))
    expect(result.current).toEqual({ role: null, canManage: false, isLoading: true })
    answer(json([memberFixture({ role: 'admin' })]))
    await waitFor(() => expect(result.current.canManage).toBe(true))
  })

  it('stops waiting and allows nothing when the list does not load', async () => {
    mockServer({ ...GUEST, [MEMBERS]: fail('The server is being updated.', 503) })
    const { result } = renderApiHook(() => useRole())
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current).toEqual({ role: null, canManage: false, isLoading: false })
  })
})
