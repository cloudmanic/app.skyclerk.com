//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { useCallback } from 'react'
import type { Page } from '../lib/api'
import { useSession } from '../lib/session'
import { accountKey } from './core'

/** What a screen may change about how a read hook loads. Anything left out keeps the app's default. */
export interface ReadOptions {
  /** Set to false to hold the request back, for example until an id is known. */
  enabled?: boolean
  /** How long loaded data counts as fresh, in milliseconds. */
  staleTime?: number
  /** Loads again this often, in milliseconds. */
  refetchInterval?: number | false
  /** Keeps showing the last result while a new filter or page loads, so the list does not blink empty. */
  keepPrevious?: boolean
}

/** Every loaded page of a list, joined into one. */
export interface PagedList<Item> {
  items: Item[]
  /** How many items the whole list has on the server. */
  total: number
  /** How many pages are loaded. */
  pages: number
}

/**
 * Builds the options both kinds of read share. A setting the screen left out must not be passed on as
 * `undefined`, because that would switch the app's default off.
 */
function sharedOptions(accountId: number | null, options: ReadOptions) {
  const shared: { enabled: boolean; staleTime?: number; refetchInterval?: number | false } = { enabled: Boolean(accountId) && (options.enabled ?? true) }
  if (options.staleTime !== undefined) shared.staleTime = options.staleTime
  if (options.refetchInterval !== undefined) shared.refetchInterval = options.refetchInterval
  return shared
}

/**
 * Makes the rule for what shows while a new filter or page loads: the last result, but only when it
 * belongs to the same business, because another business's rows must never show.
 */
function keepSameAccount(accountId: number | null) {
  return <Data>(previous: Data | undefined, previousQuery: { queryKey: readonly unknown[] } | undefined): Data | undefined => (previousQuery?.queryKey[1] === accountId ? previous : undefined)
}

/**
 * Reads something that belongs to the open business. The key starts with the business, so switching
 * business loads it again and `useRefresh()` reaches it. Nothing is asked for while no business is open.
 */
export function useAccountQuery<Data>(parts: unknown[], load: () => Promise<Data>, options: ReadOptions = {}) {
  const { accountId } = useSession()
  return useQuery({
    queryKey: accountKey(...parts),
    queryFn: load,
    ...sharedOptions(accountId, options),
    ...(options.keepPrevious ? { placeholderData: keepSameAccount(accountId) } : {}),
  })
}

/**
 * Returns a function that waits for a change and then shows its reply everywhere. It is for what a business has one
 * of, where every change answers with the whole thing, so that nothing has to be loaded again.
 */
export function useKeepReply<Data>(part: string): (change: Promise<Data>) => Promise<Data> {
  const client = useQueryClient()
  return useCallback(
    async (change) => {
      // Another business can be open by the time the reply is in, so the place to keep it is settled now.
      const key = accountKey(part)
      const saved = await change
      // A load that began before the change would bring the old data back.
      await client.cancelQueries({ queryKey: key })
      client.setQueryData(key, saved)
      return saved
    },
    [client, part],
  )
}

/**
 * Joins the loaded pages into one list. A row can arrive twice when the list changes between two page
 * loads, and two rows with one id would break the drawing of the list, so the first copy wins.
 */
export function joinPages<Item extends { id: number }>(data: InfiniteData<Page<Item>, number>): PagedList<Item> {
  const seen = new Set<number>()
  const items: Item[] = []
  for (const page of data.pages) {
    for (const item of page.items) {
      if (seen.has(item.id)) continue
      seen.add(item.id)
      items.push(item)
    }
  }
  return { items, total: data.pages.at(-1)?.total ?? 0, pages: data.pages.length }
}

/**
 * Reads a long list of the open business a page at a time, for a "load more" button. `fetchNextPage`
 * adds the next page, and `hasNextPage` turns false after the last one.
 */
export function useAccountPages<Item extends { id: number }>(parts: unknown[], loadPage: (page: number) => Promise<Page<Item>>, options: ReadOptions = {}) {
  const { accountId } = useSession()
  return useInfiniteQuery({
    queryKey: accountKey(...parts),
    queryFn: ({ pageParam }) => loadPage(pageParam),
    initialPageParam: 1,
    getNextPageParam: (last: Page<Item>, pages: Page<Item>[]) => (last.lastPage ? undefined : pages.length + 1),
    select: joinPages<Item>,
    ...sharedOptions(accountId, options),
    ...(options.keepPrevious ? { placeholderData: keepSameAccount(accountId) } : {}),
  })
}
