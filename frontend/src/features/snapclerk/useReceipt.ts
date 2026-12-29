//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'
import { accountKey } from '../../api/core'
import { listSnapClerk, SNAPCLERK_PAGE_SIZE, useSnapClerkInfinite } from '../../api/snapclerk'
import type { SnapClerk } from '../../api/types'
import { ApiError } from '../../lib/api'

/** How many receipts a search page asks for. The most the server gives, so an old receipt is found in few calls. */
const SEARCH_PAGE_SIZE = 100

/** The most pages a search reads, so a wrong answer from the server cannot loop for ever. */
const MAX_SEARCH_PAGES = 20

/** A receipt loaded this recently is shown without asking the server again. */
const FRESH_MS = 30_000

/** How often an open receipt is loaded again, so its file links never get near the five minutes they work for. */
export const RELOAD_MS = 3 * 60_000

/**
 * Finds one receipt, with file links that work now. The server can only list receipts, newest first, so
 * this reads pages until it is past the id.
 */
export async function findReceipt(id: number): Promise<SnapClerk> {
  for (let page = 1; page <= MAX_SEARCH_PAGES; page++) {
    const result = await listSnapClerk({ page, limit: SEARCH_PAGE_SIZE })
    const found = result.items.find((item) => item.id === id)
    if (found) return found
    const oldest = result.items.at(-1)
    if (result.lastPage || !oldest || oldest.id < id) break
  }
  throw new ApiError(404, 'We could not find this receipt.')
}

/** One receipt and what is known about its loading. */
export interface LoadedReceipt {
  receipt: SnapClerk | undefined
  /** When the receipt on screen came from the server, which is how old its file links are. */
  loadedAt: number
  isLoading: boolean
  /** Why there is no receipt to show, or null. */
  error: unknown
  /** Loads the receipt again and returns it with new file links. Throws when that fails. */
  reload: () => Promise<SnapClerk>
}

/**
 * One receipt by its id. It shows the copy from the list at once when the list has it, loads its own
 * when the list does not or its copy is old, and takes whichever of the two is newer, so a receipt the
 * list sees change status changes here too.
 */
export function useReceipt(id: number): LoadedReceipt {
  const list = useSnapClerkInfinite(SNAPCLERK_PAGE_SIZE)
  const fromList = list.data?.items.find((item) => item.id === id)
  const listAt = list.dataUpdatedAt
  const isValid = Number.isInteger(id) && id > 0

  const one = useQuery({
    queryKey: accountKey('snapclerk', 'receipt', id),
    queryFn: () => findReceipt(id),
    enabled: isValid,
    staleTime: FRESH_MS,
    refetchInterval: RELOAD_MS,
    initialData: () => fromList,
    initialDataUpdatedAt: () => listAt,
  })
  const { refetch } = one

  const reload = useCallback(async () => {
    const result = await refetch({ throwOnError: true })
    if (!result.data) throw new ApiError(404, 'We could not find this receipt.')
    return result.data
  }, [refetch])

  const listIsNewer = Boolean(fromList) && listAt >= one.dataUpdatedAt
  const receipt = listIsNewer ? fromList : one.data
  return {
    receipt,
    loadedAt: listIsNewer ? listAt : one.dataUpdatedAt,
    isLoading: !receipt && isValid && !one.isError,
    error: receipt ? null : isValid ? one.error : new ApiError(404, 'We could not find this receipt.'),
    reload,
  }
}
