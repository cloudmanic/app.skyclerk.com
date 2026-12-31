//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { LedgerFilters } from '../../api/ledger'
import type { EntryType } from '../../app/shell-context'
import { formatDate, parseDay, toDayString } from '../../lib/dates'

/** What the ledger is narrowed to. All of it lives in the address, so a view can be shared and survives a reload. */
export interface LedgerFilter {
  /** Income only, expenses only, or both. */
  type: EntryType | null
  /** Text to find in the contact's names. */
  search: string
  categoryId: number | null
  /** Entries with any of these labels. */
  labelIds: number[]
  year: number | null
  /** The first day of a range, as "2026-01-31". */
  from: string | null
  /** The last day of a range. */
  to: string | null
}

/** A change to the filter. It is given the filter as it stands now and returns the new one. */
export type FilterEdit = (filter: LedgerFilter) => LedgerFilter

/** The ledger with nothing narrowed. */
export const NO_FILTER: LedgerFilter = { type: null, search: '', categoryId: null, labelIds: [], year: null, from: null, to: null }

/** The names the filter goes by in the address. */
const KEYS = ['type', 'search', 'category', 'labels', 'year', 'from', 'to'] as const

/**
 * Reads a whole number above zero, or nothing. An address can be typed by hand, so anything else is dropped.
 */
function readId(value: string | null): number | null {
  if (!value || !/^\d{1,15}$/.test(value)) return null
  const id = Number(value)
  return id > 0 ? id : null
}

/**
 * Reads a day written as "2026-01-31". A day that does not exist, such as February 31, is dropped.
 */
function readDay(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const day = parseDay(value)
  return day && toDayString(day) === value ? value : null
}

/**
 * Reads the filter from the address. Whatever makes no sense there is left out, never guessed at.
 */
export function readFilter(params: URLSearchParams): LedgerFilter {
  const type = params.get('type')
  const year = params.get('year')
  let from = readDay(params.get('from'))
  let to = readDay(params.get('to'))
  if (from && to && from > to) [from, to] = [to, from]
  const labelIds = (params.get('labels') ?? '').split(',').map(readId).filter((id): id is number => id !== null)
  return {
    type: type === 'income' || type === 'expense' ? type : null,
    search: (params.get('search') ?? '').trim(),
    categoryId: readId(params.get('category')),
    // A label counts once, and the same labels always read the same way whatever order they were picked in.
    labelIds: [...new Set(labelIds)].sort((a, b) => a - b),
    year: year && /^(19|2\d)\d{2}$/.test(year) ? Number(year) : null,
    from,
    to,
  }
}

/**
 * Writes the filter into the address and keeps whatever else is there.
 */
export function writeFilter(filter: LedgerFilter, current: URLSearchParams = new URLSearchParams()): URLSearchParams {
  const clean = readFilter(writeRaw(filter))
  const next = new URLSearchParams(current)
  const written = writeRaw(clean)
  for (const key of KEYS) {
    const value = written.get(key)
    if (value) next.set(key, value)
    else next.delete(key)
  }
  return next
}

/**
 * Writes the filter's values as text, without checking them.
 */
function writeRaw(filter: LedgerFilter): URLSearchParams {
  const params = new URLSearchParams()
  if (filter.type) params.set('type', filter.type)
  if (filter.search.trim()) params.set('search', filter.search.trim())
  if (filter.categoryId) params.set('category', String(filter.categoryId))
  if (filter.labelIds.length > 0) params.set('labels', filter.labelIds.join(','))
  if (filter.year) params.set('year', String(filter.year))
  if (filter.from) params.set('from', filter.from)
  if (filter.to) params.set('to', filter.to)
  return params
}

/**
 * Says whether two filters ask for the same entries.
 */
export function sameFilter(a: LedgerFilter, b: LedgerFilter): boolean {
  return writeFilter(a).toString() === writeFilter(b).toString()
}

/**
 * Counts the choices made in the filter sheet. The type and the search have controls of their own.
 */
export function choiceCount(filter: LedgerFilter): number {
  return (filter.categoryId ? 1 : 0) + filter.labelIds.length + (filter.year ? 1 : 0) + (filter.from || filter.to ? 1 : 0)
}

/**
 * Says whether the ledger is narrowed at all.
 */
export function isFiltered(filter: LedgerFilter): boolean {
  return Boolean(filter.type) || filter.search.trim() !== '' || choiceCount(filter) > 0
}

/**
 * Changes the type. A category belongs to one type, so it goes when switching straight from one to the other.
 */
export function switchType(filter: LedgerFilter, type: EntryType | null): LedgerFilter {
  const crossed = filter.type !== null && type !== null && filter.type !== type
  return { ...filter, type, categoryId: crossed ? null : filter.categoryId }
}

/**
 * Adds a label to the filter, or takes it out when it is there.
 */
export function toggleLabel(filter: LedgerFilter, id: number): LedgerFilter {
  const labelIds = filter.labelIds.includes(id) ? filter.labelIds.filter((other) => other !== id) : [...filter.labelIds, id].sort((a, b) => a - b)
  return { ...filter, labelIds }
}

/**
 * Drops the choices of the filter sheet and keeps the type and the search.
 */
export function clearChoices(filter: LedgerFilter): LedgerFilter {
  return { ...filter, categoryId: null, labelIds: [], year: null, from: null, to: null }
}

/**
 * Turns the filter into what the server calls take.
 */
export function apiFilters(filter: LedgerFilter): LedgerFilters {
  return { type: filter.type ?? 'all', search: filter.search.trim(), categoryId: filter.categoryId, labelIds: filter.labelIds, year: filter.year, startDate: filter.from, endDate: filter.to }
}

/**
 * Writes the range of days as a filter chip shows it: "Jan 1 – Mar 31, 2026", "From Jan 1, 2026" or "Until Mar 31, 2026".
 */
export function rangeText(filter: Pick<LedgerFilter, 'from' | 'to'>): string | null {
  const from = filter.from ? parseDay(filter.from) : null
  const to = filter.to ? parseDay(filter.to) : null
  if (from && to) {
    if (from.getFullYear() === to.getFullYear()) return `${from.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${formatDate(to)}`
    return `${formatDate(from)} – ${formatDate(to)}`
  }
  if (from) return `From ${formatDate(from)}`
  if (to) return `Until ${formatDate(to)}`
  return null
}
