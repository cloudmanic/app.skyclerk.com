//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { track } from '../lib/analytics'
import { api } from '../lib/api'
import { orEmpty } from './normalize'
import { useAccountQuery, type ReadOptions } from './query'
import type { Account } from './types'

/** What can be changed about a business. A new `owner_id` hands the business to another member. */
export type AccountChanges = Partial<Pick<Account, 'name' | 'locale' | 'currency' | 'owner_id'>>

/**
 * Gets the open business.
 */
export function getAccount(): Promise<Account> {
  return api.get<Account>('/account')
}

/**
 * Saves changes to the open business. Only its owner may. The server overwrites the name, the locale,
 * the currency and the owner on every save, so the business as it is now is passed along with what
 * changes, and all four are always sent.
 */
export async function updateAccount(current: Account, changes: AccountChanges = {}): Promise<Account> {
  const next = { ...current, ...changes }
  const saved = await api.put<Account>('/account', { name: next.name.trim(), locale: next.locale, currency: next.currency, owner_id: Number(next.owner_id) })
  track('account-update')
  return saved
}

/**
 * Empties the open business: every entry, contact, category, label, file and receipt goes, and the
 * starting categories come back. Its people and its billing stay. Only its owner may.
 */
export async function clearAccount(): Promise<void> {
  await api.post('/account/clear', {})
  track('account-clear')
}

/**
 * Deletes the open business for good and returns the businesses the person still has. An empty list
 * means the person's own sign-in was deleted with it, so the app must sign out. Only its owner may.
 */
export async function deleteAccount(): Promise<Account[]> {
  const remaining = orEmpty(await api.post<Account[] | null>('/account/delete', {}))
  track('account-delete')
  return remaining
}

/**
 * Adds another business for the signed-in person, who becomes its owner. It is paid for together with
 * the open business.
 */
export async function createAccount(name: string): Promise<Account> {
  const account = await api.post<Account>('/account/new', { name: name.trim() })
  track('account-new', { accountId: account.id })
  return account
}

/**
 * Turns the star of a business on or off and returns the business as the server now holds it. Any member
 * may. The business need not be the open one, so its id goes in the address.
 */
export async function starAccount(accountId: number, starred: boolean): Promise<Account> {
  const saved = await api.put<Account>(`/api/v3/${accountId}/account/star`, { starred }, { scope: 'root' })
  track('account-star', { starredAccountId: accountId, starred })
  return saved
}

/**
 * The open business, read from the server. The copy that came with the signed-in person (`useAccount`
 * in `core.ts`) is enough for most screens.
 */
export function useAccountDetails(options?: ReadOptions) {
  return useAccountQuery(['account', 'details'], getAccount, options)
}
