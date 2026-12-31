//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { identify, resetAnalytics } from '../lib/analytics'
import { api } from '../lib/api'
import { getSession, setAccountId, signOut, useSession } from '../lib/session'
import { decodeEntities } from '../lib/text'
import type { Account, Me } from './types'

/**
 * Builds the cache key for data that belongs to the open business. Every such key starts the same way, so
 * each business has its own cache and one call can refresh all of a business's data.
 */
export function accountKey(...parts: unknown[]): unknown[] {
  return ['account', getSession().accountId, ...parts]
}

/**
 * Gets the signed-in person from the server and tells analytics who they are.
 */
export async function fetchMe(): Promise<Me> {
  const me = await api.get<Me>('/oauth/me', { scope: 'root' })
  // The server stores names escaped, so they are decoded once here for every screen.
  const clean = { ...me, first_name: decodeEntities(me.first_name), last_name: decodeEntities(me.last_name), accounts: me.accounts ?? [] }
  identify(clean)
  return clean
}

/**
 * The signed-in person. It loads once and is shared by every screen.
 */
export function useMe() {
  const { token, userId } = useSession()
  return useQuery({ queryKey: ['me', userId], queryFn: fetchMe, enabled: Boolean(token && userId), staleTime: 60_000 })
}

/**
 * Says which of two businesses comes first by name. Case and accents do not count, and a number in a name
 * counts as a number, so "Shop 2" is before "Shop 10".
 */
function byName(a: Account, b: Account): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }) || a.id - b.id
}

/**
 * Splits businesses into the starred ones and the others, each in alphabetical order.
 */
export function splitByStar(accounts: Account[]): { starred: Account[]; others: Account[] } {
  return { starred: accounts.filter((item) => item.starred).sort(byName), others: accounts.filter((item) => !item.starred).sort(byName) }
}

/**
 * Puts businesses in the order every list shows them: the starred ones first, then the others, each in
 * alphabetical order.
 */
export function sortAccounts(accounts: Account[]): Account[] {
  const { starred, others } = splitByStar(accounts)
  return [...starred, ...others]
}

/** The open business and what the signed-in person may do in it. */
export interface CurrentAccount {
  me: Me | undefined
  /** The open business. Undefined until the person has loaded. */
  account: Account | undefined
  /** Every business the person can open: the starred ones first, then the others, each in alphabetical order. */
  accounts: Account[]
  /** True when the person owns the open business. Only the owner may change its settings or pay for it. */
  isOwner: boolean
}

/**
 * The open business, taken from the list that came with the signed-in person.
 */
export function useAccount(): CurrentAccount {
  const { accountId } = useSession()
  const { data: me } = useMe()
  const accounts = useMemo(() => sortAccounts(me?.accounts ?? []), [me])
  const account = accounts.find((item) => item.id === accountId)
  return { me, account, accounts, isOwner: Boolean(me && account && account.owner_id === me.id) }
}

/**
 * Returns a function that marks all of the open business's data as old, so every screen loads it again.
 * Call it after anything is saved or deleted. Pass parts of a key to refresh only that data.
 */
export function useRefresh(): (...parts: unknown[]) => Promise<void> {
  const client = useQueryClient()
  return useCallback((...parts: unknown[]) => client.invalidateQueries({ queryKey: accountKey(...parts) }), [client])
}

/**
 * Returns a function that loads the signed-in person and their businesses again. Call it after a change
 * to the person's own name or email, or to a business's name, currency or owner, or after a business is
 * added or removed: those live with the person, so `useRefresh()` does not reach them.
 */
export function useRefreshMe(): () => Promise<void> {
  const client = useQueryClient()
  return useCallback(() => client.invalidateQueries({ queryKey: ['me'] }), [client])
}

/**
 * Opens another business.
 */
export function switchAccount(accountId: number) {
  setAccountId(accountId)
}

/**
 * Signs out: forgets the sign-in, drops everything that was loaded, and stops filing events under this person.
 * Pass `expired` when the server refused the sign-in, so the person returns to their screen after signing in.
 */
export function logout(client: QueryClient, options: { expired?: boolean } = {}) {
  signOut(options)
  client.clear()
  resetAnalytics()
}
