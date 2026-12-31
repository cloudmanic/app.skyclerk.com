//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { api, type Page, type QueryValue } from '../lib/api'
import { decodeEntities } from '../lib/text'
import { categoryKind, type Category, type CategoryType, type LedgerEntry, type User } from './types'

/** A category as the server writes it: the kind is a number inside an entry, a word in a list, or empty. */
export type RawCategory = Omit<Category, 'type'> & { type?: CategoryType | number | '' | null }

/** An entry as the server writes it. Its lists are null when the entry rides inside an activity. */
export type RawLedgerEntry = Omit<LedgerEntry, 'category' | 'labels' | 'files'> & {
  category?: RawCategory | null
  labels?: LedgerEntry['labels'] | null
  files?: LedgerEntry['files'] | null
}

/** The most pages `getEveryPage` will ask for, so a wrong answer from the server cannot loop for ever. */
const MAX_PAGES = 10

/**
 * Returns a list, or an empty one when the server sent null where a list belongs.
 */
export function orEmpty<Item>(list: Item[] | null | undefined): Item[] {
  return Array.isArray(list) ? list : []
}

/**
 * Returns a time the server sent, or null when it is the server's way of writing "never" (year 1).
 * Left as it is, "never" would be drawn as a real date.
 */
export function realTime(value: string | null | undefined): string | null {
  if (!value || value.startsWith('0001-01-01')) return null
  return value
}

/**
 * Rounds an amount to whole cents. The server adds amounts up without rounding, so a total can arrive
 * as 1200.1000000000001.
 */
export function roundCents(value: number | null | undefined): number {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return 0
  return (Math.sign(amount) * Math.round(Math.abs(amount) * 100)) / 100 || 0
}

/**
 * Gets one page of a list. The server says "more pages follow" for an empty page and for a list it sent
 * whole, which would leave a "load more" button that loads nothing, so both count as the last page.
 */
export async function getPage<Item>(path: string, query: Record<string, QueryValue> = {}): Promise<Page<Item>> {
  const page = await api.page<Item>(path, { query })
  return { ...page, lastPage: page.lastPage || page.items.length === 0 || page.limit <= 0 }
}

/**
 * Gets every page of a short list, such as the categories, which the server cuts off at 500 a page.
 */
export async function getEveryPage<Item>(path: string, query: Record<string, QueryValue> = {}): Promise<Item[]> {
  const items: Item[] = []
  for (let page = 1; page <= MAX_PAGES; page++) {
    const result = await getPage<Item>(path, { ...query, page })
    items.push(...result.items)
    if (result.lastPage) break
  }
  return items
}

/**
 * Gives a category its kind as a word, however the server wrote it.
 */
export function cleanCategory(raw: RawCategory | null | undefined): Category {
  return { ...raw, id: raw?.id ?? 0, name: raw?.name ?? '', type: categoryKind((raw?.type || undefined) as CategoryType | number | undefined) }
}

/**
 * Makes an entry safe to draw: its category's kind is a word and its lists are never null.
 */
export function cleanEntry(raw: RawLedgerEntry): LedgerEntry {
  return { ...raw, note: raw.note ?? '', category: cleanCategory(raw.category), labels: orEmpty(raw.labels), files: orEmpty(raw.files) }
}

/**
 * Shows a person's name as they typed it. The server stores names escaped ("O&#39;Brien"), and sends an
 * empty person for someone who no longer exists.
 */
export function cleanUser(raw: Partial<User> | null | undefined): User {
  return { ...raw, id: raw?.id ?? 0, email: raw?.email ?? '', first_name: decodeEntities(raw?.first_name), last_name: decodeEntities(raw?.last_name) }
}
