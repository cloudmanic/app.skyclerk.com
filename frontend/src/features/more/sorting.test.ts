//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import type { Category, Label } from '../../api/types'
import { canDelete, deleteWarning, detail, GROUP_ORDER, groupOf, GROUPS, lockedMessage, sortingItems, usage, type SortingItem } from './sorting'

const CATEGORIES: Category[] = [
  { id: 1, name: 'Sales', type: 'income', count: 4 },
  { id: 2, name: 'Other', type: 'income', count: 3 },
  { id: 3, name: 'Rent', type: 'expense', count: 1 },
  { id: 4, name: ' other ', type: 'expense', count: 3 },
  { id: 5, name: 'Travel', type: 'expense' },
]
const LABELS: Label[] = [
  { id: 9, name: 'Client A', count: 2 },
  { id: 10, name: 'Sales' },
]

/** Builds one item. */
function item(over: Partial<SortingItem> = {}): SortingItem {
  return { id: 1, name: 'Travel', count: 0, group: 'expense', sharesName: false, ...over }
}

describe('groups', () => {
  it('names the three lists', () => {
    expect(GROUP_ORDER).toEqual(['income', 'expense', 'labels'])
    expect(GROUPS.income).toMatchObject({ title: 'Income categories', noun: 'income category', add: 'Add an income category' })
    expect(GROUPS.expense).toMatchObject({ title: 'Expense categories', noun: 'expense category', add: 'Add an expense category' })
    expect(GROUPS.labels).toMatchObject({ title: 'Labels', noun: 'label', add: 'Add a label' })
  })

  it('reads the list an address names and falls back to the first', () => {
    expect(groupOf('expense')).toBe('expense')
    expect(groupOf('labels')).toBe('labels')
    expect(groupOf('income')).toBe('income')
    expect(groupOf('nonsense')).toBe('income')
    expect(groupOf(null)).toBe('income')
  })
})

describe('sortingItems', () => {
  const items = sortingItems(CATEGORIES, LABELS)

  it('keeps every category and label, in the server\'s order', () => {
    expect(items.map((entry) => `${entry.group}:${entry.id}`)).toEqual(['income:1', 'income:2', 'expense:3', 'expense:4', 'expense:5', 'labels:9', 'labels:10'])
  })

  it('reads a missing count as zero', () => {
    expect(items[3]).toMatchObject({ group: 'expense', count: 3 })
    expect(items[4].count).toBe(0)
    expect(items[6].count).toBe(0)
  })

  it('marks categories whose name the other kind also has, whatever the case and spaces', () => {
    expect(items.filter((entry) => entry.sharesName).map((entry) => entry.id)).toEqual([2, 4])
  })

  it('does not count a label as a namesake of a category', () => {
    expect(items[0].sharesName).toBe(false)
    expect(items[6].sharesName).toBe(false)
  })
})

describe('what a row says and offers', () => {
  it('lets an unused category go', () => {
    expect(canDelete(item())).toBe(true)
    expect(detail(item())).toBe('Not used yet')
    expect(deleteWarning(item())).toBe('No entry uses it.')
  })

  it('keeps a category that entries use, and says how many', () => {
    expect(canDelete(item({ count: 1 }))).toBe(false)
    expect(detail(item({ count: 1 }))).toBe('In use by 1 entry')
    expect(detail(item({ count: 12 }))).toBe('In use by 12 entries')
    expect(lockedMessage(item({ count: 1 }))).toBe('It is on 1 entry. Move it to another category first, then you can delete it here.')
    expect(lockedMessage(item({ count: 12 }))).toBe('It is on 12 entries. Move them to another category first, then you can delete it here.')
  })

  it('leaves a category with a namesake to the server', () => {
    const shared = item({ count: 3, sharesName: true })
    expect(canDelete(shared)).toBe(true)
    expect(detail(shared)).toBe('3 entries')
    expect(deleteWarning(shared)).toBe('It can only be deleted while no entry uses it.')
  })

  it('always lets a label go, and says what happens to its entries', () => {
    expect(canDelete(item({ group: 'labels', count: 5 }))).toBe(true)
    expect(usage(item({ group: 'labels', count: 5 }))).toBe('5 entries')
    expect(deleteWarning(item({ group: 'labels', count: 0 }))).toBe('No entry uses it.')
    expect(deleteWarning(item({ group: 'labels', count: 1 }))).toBe('One entry carries this label. It comes off that entry, and the entry stays.')
    expect(deleteWarning(item({ group: 'labels', count: 5 }))).toBe('5 entries carry this label. It comes off all of them, and the entries stay.')
  })
})
