//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { TEST_ACCOUNT, TEST_ME } from '../test/render'
import { fail, json, mockServer } from '../test/server'
import { useMembers, useRole } from './members'
import { memberFixture, renderApiHook } from './testing'

const MEMBERS = 'GET /api/v3/1/members'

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
