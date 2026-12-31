//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { track } from '../lib/analytics'
import { api, ApiError, type Page, type QueryValue } from '../lib/api'
import { parseDay, toDayString } from '../lib/dates'
import { findOrCreateContact } from './contacts'
import { ledgerBody, ledgerContact, type LedgerBody, type LedgerInput } from './ledger-input'
import { cleanEntry, getPage, orEmpty, roundCents, type RawLedgerEntry } from './normalize'
import { useAccountPages, useAccountQuery, type ReadOptions } from './query'
import type { CategoryKind, Contact, LedgerEntry, LedgerPlSummary, LedgerSummary } from './types'

export { ledgerBody, ledgerInputFrom, type LedgerBody, type LedgerInput } from './ledger-input'

/** How many entries the server sends a page. It cannot be changed. */
export const LEDGER_PAGE_SIZE = 25

/** How many entries are deleted at the same time when several are picked. */
const DELETES_AT_ONCE = 4

/** Which side of the books to show. */
export type LedgerType = 'all' | CategoryKind

/** What the ledger is narrowed by. Everything is optional, and an empty value means "no filter". */
export interface LedgerFilters {
  type?: LedgerType
  /** Finds entries whose contact's company, first or last name holds this text. Nothing else is searched. */
  search?: string
  categoryId?: number | null
  /** Entries that carry any one of these labels. */
  labelIds?: number[]
  year?: number | null
  /** The first day to include, as "2026-01-31". */
  startDate?: string | null
  /** The last day to include, as "2026-01-31". */
  endDate?: string | null
}

/** One page of the ledger to ask for. */
export interface LedgerListParams extends LedgerFilters {
  page?: number
  order?: 'LedgerDate' | 'LedgerId'
  sort?: 'ASC' | 'DESC'
}

/** What came of deleting several entries. */
export interface DeletedEntries {
  deleted: number[]
  failed: { id: number; error: unknown }[]
}

/**
 * Returns the label ids of a filter as clean whole numbers, each once.
 */
function labelIdsOf(filters: LedgerFilters): number[] {
  return [...new Set((filters.labelIds ?? []).map(Number).filter((id) => Number.isInteger(id) && id > 0))]
}

/**
 * Returns the day after a day, or nothing for text that is no day.
 */
function dayAfter(day: string): string | undefined {
  const date = parseDay(day.slice(0, 10))
  if (!date) return undefined
  date.setDate(date.getDate() + 1)
  return toDayString(date)
}

/**
 * Works out the first and last day to ask for. A year is sent as its first and last day, so it can be
 * combined with a range and so its last day is not lost (see `filterQuery`).
 */
function dayRange({ year, startDate, endDate }: LedgerFilters): { start?: string; end?: string } {
  let start = startDate && parseDay(startDate.slice(0, 10)) ? startDate.slice(0, 10) : undefined
  let end = endDate && parseDay(endDate.slice(0, 10)) ? endDate.slice(0, 10) : undefined
  if (year && Number.isInteger(year) && year >= 1000 && year <= 9999) {
    if (!start || start < `${year}-01-01`) start = `${year}-01-01`
    if (!end || end > `${year}-12-31`) end = `${year}-12-31`
  }
  return { start, end }
}

/**
 * Builds the query the server takes for a set of filters. The server compares an entry's date and time
 * to the last day as text, which leaves out everything on that day, so the day after is sent instead.
 */
function filterQuery(filters: LedgerFilters): Record<string, QueryValue> {
  const { start, end } = dayRange(filters)
  return {
    type: filters.type && filters.type !== 'all' ? filters.type : undefined,
    search: filters.search?.trim(),
    category_id: filters.categoryId || undefined,
    label_ids: labelIdsOf(filters).join(','),
    start_date: start,
    end_date: end ? dayAfter(end) : undefined,
  }
}

/**
 * Says whether a name holds the searched text the way the server's own search decides it: letters a to z
 * match in either case, `%` stands for any text and `_` for any one character.
 */
function holdsText(name: string | undefined, search: string): boolean {
  /** Lowers only a to z, as the server's database does. */
  const lower = (text: string) => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase())
  const pattern = [...lower(search)].map((char) => (char === '%' ? '.*' : char === '_' ? '.' : char.replace(/[\\^$.*+?()[\]{}|/]/, '\\$&'))).join('')
  return new RegExp(pattern, 'su').test(lower(name ?? ''))
}

/**
 * Says whether the server ignored a filter. It drops a search that no contact matches, and a label
 * filter that no entry carries, and sends every entry back. Had it applied the filter, the rows would
 * match it, so rows of which none matches mean the true answer is "nothing found".
 */
function filterWasDropped(entries: LedgerEntry[], filters: LedgerFilters): boolean {
  if (entries.length === 0) return false
  const search = filters.search?.trim()
  if (search && !entries.some(({ contact }) => [contact?.name, contact?.first_name, contact?.last_name].some((name) => holdsText(name, search)))) return true
  const labelIds = labelIdsOf(filters)
  return labelIds.length > 0 && !entries.some((entry) => entry.labels.some((label) => labelIds.includes(label.id)))
}

/**
 * Gets one page of the ledger, newest first. A page holds 25 entries.
 */
export async function listLedger(params: LedgerListParams = {}): Promise<Page<LedgerEntry>> {
  const page = await getPage<RawLedgerEntry>('/ledger', { page: params.page ?? 1, ...filterQuery(params), order: params.order, sort: params.sort })
  const items = page.items.map(cleanEntry)
  if (filterWasDropped(items, params)) return { items: [], lastPage: true, total: 0, limit: page.limit, offset: 0 }
  return { ...page, items }
}

/**
 * Gets one entry. Its file links are fresh, and good for five minutes.
 */
export async function getLedger(id: number): Promise<LedgerEntry> {
  return cleanEntry(await api.get<RawLedgerEntry>(`/ledger/${id}`))
}

/**
 * Builds the body for a save and makes sure its contact is a stored one. A contact sent by name alone
 * can be filed under a different contact by the server, so a new name is found or added first.
 */
async function bodyWithStoredContact(input: LedgerInput, id?: number): Promise<{ body: LedgerBody; contact: Partial<Contact> }> {
  const body = ledgerBody(input, id)
  if (body.contact.id) return { body, contact: input.contact }
  try {
    const contact = await findOrCreateContact(input.contact)
    return { body: { ...body, contact: ledgerContact(contact) }, contact }
  } catch (error) {
    // A form shows this next to its contact field, which the server names `contact` on an entry.
    if (error instanceof ApiError && error.fields.name) throw new ApiError(error.status, error.message, { contact: error.fields.name })
    throw error
  }
}

/**
 * Adds an entry and returns it as stored.
 */
export async function createLedger(input: LedgerInput): Promise<LedgerEntry> {
  const { body, contact } = await bodyWithStoredContact(input)
  const entry = cleanEntry(await api.post<RawLedgerEntry>('/ledger', body))
  track('ledger-create', { ledgerEntryType: entry.amount > 0 ? 'income' : 'expense' })
  // The answer to an add comes without the contact's picture.
  return { ...entry, contact: { ...entry.contact, avatar_url: entry.contact.avatar_url || contact.avatar_url || '' } }
}

/**
 * Saves an entry and returns it read fresh from the server, because the answer to a save is only an
 * echo of what was sent. The input must hold the whole entry: the server replaces the labels and the
 * files with what it is given.
 */
export async function updateLedger(id: number, input: LedgerInput): Promise<LedgerEntry> {
  // The server stores whoever the body names as the maker, so an input without one would wipe it.
  const addedById = input.addedById ?? (await getLedger(id)).added_by_id
  const { body } = await bodyWithStoredContact({ ...input, addedById }, id)
  const echo = await api.put<RawLedgerEntry>(`/ledger/${id}`, body)
  track('ledger-update')
  try {
    return await getLedger(id)
  } catch {
    // The save itself went through, so a failed second read must not look like a failed save.
    return cleanEntry(echo)
  }
}

/**
 * Deletes one entry.
 */
export async function deleteLedger(id: number): Promise<void> {
  await api.delete(`/ledger/${id}`)
  track('ledger-delete')
}

/**
 * Deletes several entries, a few at a time. One that fails does not stop the rest; the answer says
 * which went and which did not.
 */
export async function deleteLedgers(ids: number[]): Promise<DeletedEntries> {
  const queue = [...new Set(ids)]
  const result: DeletedEntries = { deleted: [], failed: [] }
  /** Takes entries off the queue one after another until none are left. */
  async function work() {
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      try {
        await deleteLedger(id)
        result.deleted.push(id)
      } catch (error) {
        result.failed.push({ id, error })
      }
    }
  }
  await Promise.all(Array.from({ length: DELETES_AT_ONCE }, work))
  return result
}

/**
 * Gets the years, labels and categories that have entries, with a count each, for the filter lists.
 * The counts follow the type only, not the other filters.
 */
export async function getLedgerSummary(type: LedgerType = 'all'): Promise<LedgerSummary> {
  const raw = await api.get<Partial<LedgerSummary> | null>('/ledger-summary', { query: { type: type === 'all' ? undefined : type } })
  return { years: orEmpty(raw?.years), labels: orEmpty(raw?.labels), categories: orEmpty(raw?.categories) }
}

/**
 * Says whether a search or a label filter matches nothing at all, which is when the server ignores it.
 */
async function filterMatchesNothing(filters: LedgerFilters): Promise<boolean> {
  const search = filters.search?.trim()
  const labelIds = labelIdsOf(filters)
  const [contacts, summary] = await Promise.all([search ? getPage<Contact>('/contacts', { search, limit: 1 }) : null, labelIds.length > 0 ? getLedgerSummary() : null])
  if (contacts && contacts.items.length === 0) return true
  return Boolean(summary && !summary.labels.some((label) => labelIds.includes(label.id)))
}

/**
 * Gets the income, expense and profit of every entry that matches the filters, not only one page.
 */
export async function getLedgerPlSummary(filters: LedgerFilters = {}): Promise<LedgerPlSummary> {
  const [nothing, raw] = await Promise.all([filterMatchesNothing(filters), api.get<Partial<LedgerPlSummary> | null>('/ledger-pl-summary', { query: filterQuery(filters) })])
  if (nothing) return { income: 0, expense: 0, profit: 0 }
  const income = roundCents(raw?.income)
  // The server cuts a total below zero off a cent short (-100.00 arrives as -99.99), so the cent is put back.
  const expense = Number(raw?.expense) < 0 ? roundCents(Number(raw?.expense) - 0.01) : 0
  return { income, expense, profit: roundCents(income + expense) }
}

/**
 * One page of the ledger.
 */
export function useLedgerList(params: LedgerListParams = {}, options?: ReadOptions) {
  return useAccountQuery(['ledger', 'list', params], () => listLedger(params), options)
}

/**
 * The ledger as one growing list, for a "load more" button.
 */
export function useLedgerInfinite(filters: Omit<LedgerListParams, 'page'> = {}, options?: ReadOptions) {
  return useAccountPages(['ledger', 'infinite', filters], (page) => listLedger({ ...filters, page }), options)
}

/**
 * One entry. It waits until the id is known.
 */
export function useLedgerEntry(id: number | null | undefined, options: ReadOptions = {}) {
  return useAccountQuery(['ledger', 'entry', id], () => getLedger(Number(id)), { ...options, enabled: Boolean(id) && (options.enabled ?? true) })
}

/**
 * The years, labels and categories the ledger can be narrowed by.
 */
export function useLedgerSummary(type: LedgerType = 'all', options?: ReadOptions) {
  return useAccountQuery(['ledger', 'summary', type], () => getLedgerSummary(type), options)
}

/**
 * The totals of every entry that matches the filters.
 */
export function useLedgerPlSummary(filters: LedgerFilters = {}, options?: ReadOptions) {
  return useAccountQuery(['ledger', 'pl-summary', filters], () => getLedgerPlSummary(filters), options)
}
