//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Page } from '../lib/api'
import { setAccountId } from '../lib/session'
import { joinPages, useAccountPages, useAccountQuery } from './query'
import { renderApiHook } from './testing'

/** Builds a page of rows with the given ids. */
function pageOf(ids: number[], lastPage: boolean, total = 5): Page<{ id: number }> {
  return { items: ids.map((id) => ({ id })), lastPage, total, limit: 2, offset: 0 }
}

describe('useAccountQuery', () => {
  it('loads under a key that starts with the open business', async () => {
    const load = vi.fn(async () => 'loaded')
    const { result, client } = renderApiHook(() => useAccountQuery(['things', 'list', { page: 1 }], load))
    await waitFor(() => expect(result.current.data).toBe('loaded'))
    expect(client.getQueryData(['account', 1, 'things', 'list', { page: 1 }])).toBe('loaded')
  })

  it('asks for nothing while no business is open', async () => {
    const load = vi.fn(async () => 'loaded')
    const { result } = renderApiHook(() => useAccountQuery(['things'], load), { signedIn: false })
    await Promise.resolve()
    expect(load).not.toHaveBeenCalled()
    expect(result.current.fetchStatus).toBe('idle')
  })

  it('waits when the screen says it is not ready', async () => {
    const load = vi.fn(async () => 'loaded')
    const { result, rerender } = renderApiHook(({ enabled }: { enabled: boolean } = { enabled: false }) => useAccountQuery(['things'], load, { enabled }))
    expect(load).not.toHaveBeenCalled()
    rerender({ enabled: true })
    await waitFor(() => expect(result.current.data).toBe('loaded'))
  })

  it('loads again for another business when the open one changes', async () => {
    const load = vi.fn(async () => 'loaded')
    const { result, client } = renderApiHook(() => useAccountQuery(['things'], load))
    await waitFor(() => expect(result.current.data).toBe('loaded'))
    act(() => setAccountId(2))
    await waitFor(() => expect(client.getQueryData(['account', 2, 'things'])).toBe('loaded'))
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('passes a fresh-for time on and leaves the default alone when none is given', async () => {
    const load = vi.fn(async () => 'loaded')
    const first = renderApiHook(() => useAccountQuery(['things'], load, { staleTime: 60_000 }))
    await waitFor(() => expect(first.result.current.data).toBe('loaded'))
    expect(first.result.current.isStale).toBe(false)

    const second = renderApiHook(() => useAccountQuery(['things'], load))
    await waitFor(() => expect(second.result.current.data).toBe('loaded'))
    expect(second.result.current.isStale).toBe(true)

    // Passing "no value" on would switch the app's own default off, and the data would count as old at once.
    const third = renderApiHook(() => useAccountQuery(['things'], load))
    third.client.setDefaultOptions({ queries: { staleTime: 60_000 } })
    third.rerender()
    await waitFor(() => expect(third.result.current.data).toBe('loaded'))
    expect(third.result.current.isStale).toBe(false)
  })

  it('keeps the last result on screen while a new filter loads, when asked to', async () => {
    let finish: (value: string) => void = () => {}
    const load = vi.fn((search: string) => (search === 'a' ? Promise.resolve('rows for a') : new Promise<string>((resolve) => (finish = resolve))))
    const { result, rerender } = renderApiHook(({ search }: { search: string } = { search: 'a' }) => useAccountQuery(['things', search], () => load(search), { keepPrevious: true }))
    await waitFor(() => expect(result.current.data).toBe('rows for a'))
    rerender({ search: 'b' })
    expect(result.current.data).toBe('rows for a')
    expect(result.current.isPlaceholderData).toBe(true)
    await act(async () => finish('rows for b'))
    await waitFor(() => expect(result.current.data).toBe('rows for b'))
  })

  it('never shows the last business\'s rows while another business loads', async () => {
    const load = vi.fn(() => new Promise<string>(() => {}))
    const { result, client } = renderApiHook(() => useAccountQuery(['things'], load, { keepPrevious: true }))
    client.setQueryData(['account', 1, 'things'], 'rows of business 1')
    await waitFor(() => expect(result.current.data).toBe('rows of business 1'))
    act(() => setAccountId(2))
    await waitFor(() => expect(result.current.data).toBeUndefined())
  })
})

describe('joinPages', () => {
  it('joins the pages in order and reports the newest total', () => {
    const joined = joinPages({ pages: [pageOf([1, 2], false, 5), pageOf([3, 4], false, 6)], pageParams: [1, 2] })
    expect(joined).toEqual({ items: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }], total: 6, pages: 2 })
  })

  it('drops a row that arrived on two pages', () => {
    const joined = joinPages({ pages: [pageOf([1, 2], false), pageOf([2, 3], true)], pageParams: [1, 2] })
    expect(joined.items.map((item) => item.id)).toEqual([1, 2, 3])
  })

  it('is empty before any page', () => {
    expect(joinPages({ pages: [], pageParams: [] })).toEqual({ items: [], total: 0, pages: 0 })
  })
})

describe('useAccountPages', () => {
  it('loads page 1, then one more page each time it is asked, until the last', async () => {
    const loadPage = vi.fn(async (page: number) => (page === 1 ? pageOf([1, 2], false) : page === 2 ? pageOf([3, 4], false) : pageOf([5], true)))
    const { result, client } = renderApiHook(() => useAccountPages(['things', 'infinite'], loadPage))
    await waitFor(() => expect(result.current.data?.items).toHaveLength(2))
    expect(result.current.hasNextPage).toBe(true)
    expect(result.current.data?.total).toBe(5)

    await act(async () => void (await result.current.fetchNextPage()))
    await waitFor(() => expect(result.current.data?.items).toHaveLength(4))
    await act(async () => void (await result.current.fetchNextPage()))
    await waitFor(() => expect(result.current.data?.items.map((item) => item.id)).toEqual([1, 2, 3, 4, 5]))
    expect(result.current.hasNextPage).toBe(false)
    expect(result.current.data?.pages).toBe(3)
    expect(loadPage.mock.calls.map(([page]) => page)).toEqual([1, 2, 3])
    expect(client.getQueryState(['account', 1, 'things', 'infinite'])).toBeDefined()
  })

  it('asks for nothing while no business is open', async () => {
    const loadPage = vi.fn(async () => pageOf([1], true))
    renderApiHook(() => useAccountPages(['things'], loadPage), { signedIn: false })
    await Promise.resolve()
    expect(loadPage).not.toHaveBeenCalled()
  })

  it('keeps the last list on screen while a new filter loads, when asked to', async () => {
    const loadPage = vi.fn((search: string) => (search === 'a' ? Promise.resolve(pageOf([1], true)) : new Promise<Page<{ id: number }>>(() => {})))
    const { result, rerender } = renderApiHook(({ search }: { search: string } = { search: 'a' }) => useAccountPages(['things', search], () => loadPage(search), { keepPrevious: true }))
    await waitFor(() => expect(result.current.data?.items).toEqual([{ id: 1 }]))
    rerender({ search: 'b' })
    expect(result.current.data?.items).toEqual([{ id: 1 }])
    expect(result.current.isPlaceholderData).toBe(true)
  })
})
