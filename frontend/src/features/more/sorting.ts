//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { Category, Label } from '../../api/types'
import { plural } from '../../lib/text'

/** The three lists entries are sorted by. */
export type SortingGroup = 'income' | 'expense' | 'labels'

/** What each list and one of its items is called. */
export const GROUPS: Record<SortingGroup, { title: string; tab: string; noun: string; add: string }> = {
  income: { title: 'Income categories', tab: 'Income', noun: 'income category', add: 'Add an income category' },
  expense: { title: 'Expense categories', tab: 'Expenses', noun: 'expense category', add: 'Add an expense category' },
  labels: { title: 'Labels', tab: 'Labels', noun: 'label', add: 'Add a label' },
}

/** The lists in the order the tabs show them. */
export const GROUP_ORDER: SortingGroup[] = ['income', 'expense', 'labels']

/** A category or a label in its list. */
export interface SortingItem {
  id: number
  name: string
  /** How many entries use it. */
  count: number
  group: SortingGroup
  /**
   * True for a category whose name another kind of category also has. The server counts entries by name,
   * so the count of such a category can belong to its namesake.
   */
  sharesName: boolean
}

/**
 * Reads the group an address names, as in `?tab=labels`. Anything else opens the first list.
 */
export function groupOf(tab: string | null | undefined): SortingGroup {
  return tab === 'expense' || tab === 'labels' ? tab : 'income'
}

/**
 * Puts the categories and the labels into one list of items, in the server's order.
 */
export function sortingItems(categories: Category[], labels: Label[]): SortingItem[] {
  const names = (kind: 'income' | 'expense') => new Set(categories.filter((category) => category.type === kind).map((category) => category.name.trim().toLowerCase()))
  const others = { income: names('expense'), expense: names('income') }
  const fromCategories = categories.map((category): SortingItem => {
    return { id: category.id, name: category.name, count: category.count ?? 0, group: category.type, sharesName: others[category.type].has(category.name.trim().toLowerCase()) }
  })
  const fromLabels = labels.map((label): SortingItem => ({ id: label.id, name: label.name, count: label.count ?? 0, group: 'labels', sharesName: false }))
  return [...fromCategories, ...fromLabels]
}

/**
 * Says whether deleting can be offered. A label can always go. A category stays while entries use it,
 * since every entry needs one; when its count may belong to a namesake the server is left to decide.
 */
export function canDelete(item: SortingItem): boolean {
  return item.group === 'labels' || item.count === 0 || item.sharesName
}

/**
 * "Not used yet", "1 entry" or "12 entries".
 */
export function usage(item: SortingItem): string {
  return item.count === 0 ? 'Not used yet' : plural(item.count, 'entry', 'entries')
}

/**
 * The quiet line under the name. It says why a category cannot be deleted.
 */
export function detail(item: SortingItem): string {
  return canDelete(item) ? usage(item) : `In use by ${usage(item)}`
}

/**
 * What to say before deleting an item.
 */
export function deleteWarning(item: SortingItem): string {
  if (item.count === 0) return 'No entry uses it.'
  if (item.group !== 'labels') return 'It can only be deleted while no entry uses it.'
  if (item.count === 1) return 'One entry carries this label. It comes off that entry, and the entry stays.'
  return `${plural(item.count, 'entry', 'entries')} carry this label. It comes off all of them, and the entries stay.`
}

/**
 * Says why a category in use stays, and how to free it.
 */
export function lockedMessage(item: SortingItem): string {
  return `It is on ${usage(item)}. Move ${item.count === 1 ? 'it' : 'them'} to another category first, then you can delete it here.`
}
