//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { track } from '../lib/analytics'
import { api } from '../lib/api'
import { getEveryPage } from './normalize'
import { useAccountQuery, type ReadOptions } from './query'
import type { Label } from './types'

/**
 * Gets the labels, sorted by name, each with how many entries carry it.
 */
export function listLabels(): Promise<Label[]> {
  return getEveryPage<Label>('/labels')
}

/**
 * Gets one label. Its count is not filled in.
 */
export function getLabel(id: number): Promise<Label> {
  return api.get<Label>(`/labels/${id}`)
}

/**
 * Adds a label. The server refuses a name already in use, with a message under `name`.
 */
export async function createLabel(name: string): Promise<Label> {
  const label = await api.post<Label>('/labels', { name: name.trim() })
  track('label-create')
  return label
}

/**
 * Renames a label.
 */
export async function updateLabel(id: number, name: string): Promise<Label> {
  const label = await api.put<Label>(`/labels/${id}`, { name: name.trim() })
  track('label-update')
  return label
}

/**
 * Deletes a label. The server never refuses: it takes the label off every entry that carries it, so
 * a screen should ask first when the label's count is above zero.
 */
export async function deleteLabel(id: number): Promise<void> {
  await api.delete(`/labels/${id}`)
  track('label-delete')
}

/**
 * The labels.
 */
export function useLabels(options?: ReadOptions) {
  return useAccountQuery(['labels', 'list'], listLabels, options)
}
