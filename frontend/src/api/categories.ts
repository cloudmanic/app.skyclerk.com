//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { track } from '../lib/analytics'
import { api } from '../lib/api'
import { cleanCategory, getEveryPage, type RawCategory } from './normalize'
import { useAccountQuery, type ReadOptions } from './query'
import { categoryCode, categoryKind, type Category, type CategoryKind, type CategoryType } from './types'

/** What a form knows about a category. The kind may be written either way: "income" or "2". */
export interface CategoryInput {
  name: string
  type: CategoryType
}

/**
 * Builds the body the server takes for a category. It lists a category's kind as a word, but only
 * accepts the number, and it needs both the name and the kind on every save.
 */
function categoryBody(input: CategoryInput): { name: string; type: '1' | '2' } {
  return { name: input.name.trim(), type: categoryCode(categoryKind(input.type)) }
}

/**
 * Gets the categories, sorted by name, each with how many entries use it. Pass a kind to get only
 * the expense or only the income categories.
 */
export async function listCategories(kind?: CategoryKind): Promise<Category[]> {
  return (await getEveryPage<RawCategory>('/categories', { type: kind })).map(cleanCategory)
}

/**
 * Gets one category. Its count is not filled in.
 */
export async function getCategory(id: number): Promise<Category> {
  return cleanCategory(await api.get<RawCategory>(`/categories/${id}`))
}

/**
 * Adds a category. The server refuses a name already in use for the same kind, with a message under `name`.
 */
export async function createCategory(input: CategoryInput): Promise<Category> {
  const category = cleanCategory(await api.post<RawCategory>('/categories', categoryBody(input)))
  track('category-create')
  return category
}

/**
 * Saves a category's name and kind.
 */
export async function updateCategory(id: number, input: CategoryInput): Promise<Category> {
  const category = cleanCategory(await api.put<RawCategory>(`/categories/${id}`, categoryBody(input)))
  track('category-update')
  return category
}

/**
 * Deletes a category. The server refuses while an entry still uses it.
 */
export async function deleteCategory(id: number): Promise<void> {
  await api.delete(`/categories/${id}`)
  track('category-delete')
}

/**
 * The categories, all of them or of one kind.
 */
export function useCategories(kind?: CategoryKind, options?: ReadOptions) {
  return useAccountQuery(['categories', 'list', kind ?? 'all'], () => listCategories(kind), options)
}
