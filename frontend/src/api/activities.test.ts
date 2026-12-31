//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { signInForTest } from '../test/render'
import { fail, mockServer, page } from '../test/server'
import { ACTIVITY_PAGE_SIZE, listActivities, useActivities, useActivitiesInfinite } from './activities'
import { rawEntryFixture, renderApiHook } from './testing'

/** An activity exactly as the server sends one. */
function rawActivity(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 4410,
    account_id: 1,
    user_id: 7,
    user: { id: 7, first_name: 'Se&#225;n', last_name: 'O&#39;Brien', email: 'sean@example.com' },
    action: 'expense',
    sub_action: 'create',
    name: 'Home Depot',
    amount: -84.12,
    message: 'Se&#225;n added an expense of $84.12 for Home Depot.',
    ledger_id: 912,
    ledger: rawEntryFixture(),
    snapclerk_id: 0,
    created_at: '2026-12-21T16:40:00Z',
    updated_at: '2026-12-21T16:40:00Z',
    ...overrides,
  }
}

beforeEach(() => {
  signInForTest()
})

describe('listActivities', () => {
  it('asks for the newest activity first', async () => {
    const server = mockServer({ 'GET /api/v3/1/activities': page([rawActivity()], { lastPage: false, total: 80 }) })
    const result = await listActivities()
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].query).toEqual({ page: '1', limit: String(ACTIVITY_PAGE_SIZE), order: 'id', sort: 'DESC' })
    expect(result).toMatchObject({ lastPage: false, total: 80 })
  })

  it('sends the page, the size and the entry asked for', async () => {
    const server = mockServer({ 'GET /api/v3/1/activities': page([]) })
    await listActivities({ page: 2, limit: 5, ledgerId: 912 })
    expect(server.requests[0].query).toEqual({ page: '2', limit: '5', order: 'id', sort: 'DESC', ledger_id: '912' })
  })

  it('leaves the entry filter out when there is no entry', async () => {
    const server = mockServer({ 'GET /api/v3/1/activities': page([]) })
    await listActivities({ ledgerId: null })
    await listActivities({ ledgerId: 0 })
    expect(server.requests.map((request) => 'ledger_id' in request.query)).toEqual([false, false])
  })

  it('shows names and the message as typed', async () => {
    mockServer({ 'GET /api/v3/1/activities': page([rawActivity()]) })
    const [activity] = (await listActivities()).items
    expect(activity.user).toMatchObject({ id: 7, first_name: 'Seán', last_name: "O'Brien" })
    expect(activity.message).toBe('Seán added an expense of $84.12 for Home Depot.')
    expect(activity).toMatchObject({ id: 4410, action: 'expense', sub_action: 'create', amount: -84.12, ledger_id: 912 })
  })

  it('cleans the entry inside an activity', async () => {
    mockServer({ 'GET /api/v3/1/activities': page([rawActivity()]) })
    const [activity] = (await listActivities()).items
    expect(activity.ledger?.id).toBe(912)
    expect(activity.ledger?.category.type).toBe('expense')
  })

  it('has no entry when it was deleted, though the server sends an empty one', async () => {
    const empty = rawEntryFixture({ id: 0, contact: {}, category: { id: 0, name: '', type: '' }, labels: null, files: null })
    mockServer({ 'GET /api/v3/1/activities': page([rawActivity({ sub_action: 'delete', ledger_id: 912, ledger: empty }), rawActivity({ id: 4411, ledger: null }), rawActivity({ id: 4412, ledger: undefined })]) })
    const result = await listActivities()
    expect(result.items.map((activity) => activity.ledger)).toEqual([null, null, null])
  })

  it('drops the lone space the server keeps for a contact without a company name', async () => {
    mockServer({ 'GET /api/v3/1/activities': page([rawActivity({ name: ' ' })]) })
    expect((await listActivities()).items[0].name).toBe('')
  })

  it('survives an activity with no person and no amount', async () => {
    mockServer({ 'GET /api/v3/1/activities': page([rawActivity({ user: null, amount: undefined, message: undefined })]) })
    const [activity] = (await listActivities()).items
    expect(activity.user).toEqual({ id: 0, first_name: '', last_name: '', email: '' })
    expect(activity.amount).toBe(0)
    expect(activity.message).toBe('')
  })

  it('ends an empty list', async () => {
    mockServer({ 'GET /api/v3/1/activities': page([], { lastPage: false }) })
    expect(await listActivities()).toMatchObject({ items: [], lastPage: true })
  })

  it('throws what the server said', async () => {
    mockServer({ 'GET /api/v3/1/activities': fail('Something went wrong.', 500) })
    await expect(listActivities()).rejects.toMatchObject({ status: 500, message: 'Something went wrong.' })
  })
})

describe('the activity hooks', () => {
  it('useActivities loads a page under an "activities" key', async () => {
    mockServer({ 'GET /api/v3/1/activities': page([rawActivity()]) })
    const { result, client } = renderApiHook(() => useActivities({ limit: 5 }))
    await waitFor(() => expect(result.current.data?.items).toHaveLength(1))
    expect(client.getQueryData(['account', 1, 'activities', 'list', { limit: 5 }])).toBeDefined()
  })

  it('useActivitiesInfinite adds a page each time more is asked for', async () => {
    const server = mockServer({
      'GET /api/v3/1/activities': (request) => (request.query.page === '1' ? page([rawActivity({ id: 3 }), rawActivity({ id: 2 })], { lastPage: false, total: 3 }) : page([rawActivity({ id: 1 })], { lastPage: true, total: 3 })),
    })
    const { result, client } = renderApiHook(() => useActivitiesInfinite({ ledgerId: 912 }))
    await waitFor(() => expect(result.current.data?.items).toHaveLength(2))
    expect(result.current.hasNextPage).toBe(true)
    await act(async () => void (await result.current.fetchNextPage()))
    await waitFor(() => expect(result.current.data?.items.map((activity) => activity.id)).toEqual([3, 2, 1]))
    expect(result.current.hasNextPage).toBe(false)
    expect(server.requests.map((request) => [request.query.page, request.query.ledger_id])).toEqual([
      ['1', '912'],
      ['2', '912'],
    ])
    expect(client.getQueryState(['account', 1, 'activities', 'infinite', { ledgerId: 912 }])).toBeDefined()
  })
})
