//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { contactFixture, rawEntryFixture } from '../../api/testing'
import { json, page, type Handler, type SeenRequest } from '../../test/server'

/** Where the test business's endpoints start. */
export const API = '/api/v3/1'

/** What a pretend entry is made of, in the words of a test. */
interface EntryParts {
  amount?: number
  /** The day, as [year, month, day]. */
  day?: [number, number, number]
  name?: string
  contactId?: number
  [key: string]: unknown
}

/**
 * Builds an entry as the server sends one, at noon of a day on the test machine's own clock, so it lands
 * in the same month wherever the tests run.
 */
export function rawEntry(id: number, { amount = -10, day = [2026, 12, 14], name = `Contact ${id}`, contactId = 500 + id, ...rest }: EntryParts = {}): Record<string, unknown> {
  return rawEntryFixture({
    id,
    amount,
    date: new Date(day[0], day[1] - 1, day[2], 12).toISOString(),
    contact_id: contactId,
    contact: contactFixture({ id: contactId, name }),
    labels: [],
    files: [],
    note: '',
    ...rest,
  })
}

/** The filter lists the pretend server offers. */
export const SUMMARY = {
  years: [
    { year: 2026, count: 30 },
    { year: 2025, count: 8 },
  ],
  labels: [
    { id: 4, name: 'Shop', count: 12 },
    { id: 7, name: 'Travel', count: 3 },
  ],
  categories: [
    { id: 9, name: 'Supplies', count: 20 },
    { id: 3, name: 'Sales', count: 18 },
  ],
}

/**
 * The endpoints the ledger's list reads, answering with the given entries on one page. Pass more
 * endpoints, or other answers for these, as the second argument.
 */
export function ledgerRoutes(entries: Array<Record<string, unknown>>, more: Record<string, Handler> = {}): Record<string, Handler> {
  return {
    [`GET ${API}/ledger`]: page(entries),
    [`GET ${API}/ledger-pl-summary`]: json({ income: 0, expense: 0, profit: 0 }),
    [`GET ${API}/ledger-summary`]: json(SUMMARY),
    ...more,
  }
}

/**
 * Splits entries into the pages the server would send, 25 at a time, by the `page` of the request.
 */
export function paged(entries: Array<Record<string, unknown>>, size = 25): Handler {
  return (request: SeenRequest) => {
    const number = Number(request.query.page ?? 1)
    const items = entries.slice((number - 1) * size, number * size)
    return page(items, { lastPage: number * size >= entries.length, total: entries.length, limit: size, offset: (number - 1) * size })
  }
}

/**
 * Builds one line of an entry's history as the server sends it.
 */
export function rawActivity(id: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    account_id: 1,
    user_id: 7,
    name: 'Home Depot',
    action: 'expense',
    sub_action: 'create',
    message: 'Jane added an expense.',
    amount: -84.12,
    user: { id: 7, first_name: 'Jane', last_name: 'Baker', email: 'jane@example.com' },
    ledger: rawEntryFixture(),
    ledger_id: 912,
    contact_id: 51,
    label_id: 0,
    category_id: 9,
    snapclerk_id: 0,
    created_at: '2026-12-14T16:12:00Z',
    ...overrides,
  }
}
