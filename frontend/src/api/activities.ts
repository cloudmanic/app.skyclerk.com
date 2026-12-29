//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { Page } from '../lib/api'
import { decodeEntities } from '../lib/text'
import { cleanEntry, cleanUser, getPage, type RawLedgerEntry } from './normalize'
import { useAccountPages, useAccountQuery, type ReadOptions } from './query'
import type { Activity, User } from './types'

/** How many activities a list asks for at a time. */
export const ACTIVITY_PAGE_SIZE = 25

/** Which activities to list. */
export interface ActivityListParams {
  page?: number
  /** How many a page, up to 100. */
  limit?: number
  /** Only what happened to this entry. */
  ledgerId?: number | null
}

/** An activity as the server writes it. */
type RawActivity = Omit<Activity, 'ledger' | 'user' | 'amount'> & { ledger?: RawLedgerEntry | null; user?: Partial<User> | null; amount?: number }

/**
 * Makes an activity safe to draw. Names are shown as typed, and an entry that is gone is null: the
 * server sends an empty entry in its place, which would otherwise be linked to.
 */
function cleanActivity(raw: RawActivity): Activity {
  return {
    ...raw,
    name: (raw.name ?? '').trim(),
    message: decodeEntities(raw.message),
    amount: raw.amount ?? 0,
    user: cleanUser(raw.user),
    ledger: raw.ledger && raw.ledger.id > 0 ? cleanEntry(raw.ledger) : null,
  }
}

/**
 * Gets one page of what happened in the business, newest first.
 */
export async function listActivities({ page = 1, limit = ACTIVITY_PAGE_SIZE, ledgerId }: ActivityListParams = {}): Promise<Page<Activity>> {
  const result = await getPage<RawActivity>('/activities', { page, limit, order: 'id', sort: 'DESC', ledger_id: ledgerId || undefined })
  return { ...result, items: result.items.map(cleanActivity) }
}

/**
 * One page of the activity.
 */
export function useActivities(params: ActivityListParams = {}, options?: ReadOptions) {
  return useAccountQuery(['activities', 'list', params], () => listActivities(params), options)
}

/**
 * The activity as one growing list, for a "load more" button.
 */
export function useActivitiesInfinite(params: Omit<ActivityListParams, 'page'> = {}, options?: ReadOptions) {
  return useAccountPages(['activities', 'infinite', params], (page) => listActivities({ ...params, page }), options)
}
