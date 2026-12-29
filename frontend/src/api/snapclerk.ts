//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { track } from '../lib/analytics'
import { api, ApiError, type Page } from '../lib/api'
import { uploadFile } from './files'
import { getPage, realTime } from './normalize'
import { useAccountPages, useAccountQuery, type ReadOptions } from './query'
import type { SnapClerk, StoredFile } from './types'

/** How many receipts a list asks for at a time. */
export const SNAPCLERK_PAGE_SIZE = 25

/** The most pages `freshSnapClerkFile` reads while it looks for a receipt. */
const MAX_SEARCH_PAGES = 20

/** Which receipts to list. */
export interface SnapClerkListParams {
  page?: number
  /** How many a page, up to 100. */
  limit?: number
}

/** What the person can say about a receipt when they send it in. All of it is free text. */
export interface SnapClerkDetails {
  note?: string
  contact?: string
  category?: string
  /** Label names: a list, or one text with commas. */
  labels?: string | string[]
  amount?: number
  lat?: string
  lon?: string
}

/**
 * Makes a receipt safe to draw: "never read" is null, not a date in year 1.
 */
function cleanSnapClerk(raw: SnapClerk): SnapClerk {
  return { ...raw, processed_at: realTime(raw.processed_at) }
}

/**
 * Gets one page of the receipts sent in, newest first.
 */
export async function listSnapClerk({ page = 1, limit = SNAPCLERK_PAGE_SIZE }: SnapClerkListParams = {}): Promise<Page<SnapClerk>> {
  const result = await getPage<SnapClerk>('/snapclerk', { page, limit, order: 'SnapClerkId', sort: 'DESC' })
  return { ...result, items: result.items.map(cleanSnapClerk) }
}

/**
 * Gets how many receipts the business has sent in this month.
 */
export async function getSnapClerkUsage(): Promise<number> {
  const answer = await api.get<{ count?: number } | null>('/snapclerk/usage')
  return Number(answer?.count) || 0
}

/**
 * Turns an uploaded file into a receipt to be read. Everyone in the business gets an email about it.
 */
export async function addSnapClerkByFileId(fileId: number, details: SnapClerkDetails = {}): Promise<SnapClerk> {
  const labels = Array.isArray(details.labels) ? details.labels.map((label) => label.trim()).filter(Boolean).join(',') : details.labels?.trim()
  const body: Record<string, unknown> = { file_id: fileId }
  const extras = { note: details.note?.trim(), contact: details.contact?.trim(), category: details.category?.trim(), labels, amount: details.amount, lat: details.lat, lon: details.lon }
  for (const [key, value] of Object.entries(extras)) if (value !== undefined && value !== '') body[key] = value
  const receipt = cleanSnapClerk(await api.post<SnapClerk>('/snapclerk/add-by-file-id', body))
  track('snapclerk-create')
  return receipt
}

/**
 * Sends a receipt in: uploads the file, then asks for it to be read.
 */
export async function snapReceipt(file: File, details: SnapClerkDetails = {}): Promise<SnapClerk> {
  const stored = await uploadFile(file)
  return addSnapClerkByFileId(stored.id, details)
}

/**
 * Gets a fresh link for a receipt's file. A file's links stop working five minutes after they were
 * made, and a receipt cannot be read on its own, so the list is read again from the page the receipt
 * was on. Newer receipts push older ones to later pages, so the search goes on from there.
 */
export async function freshSnapClerkFile(id: number, { page = 1, limit = SNAPCLERK_PAGE_SIZE }: SnapClerkListParams = {}): Promise<StoredFile> {
  for (let at = page; at < page + MAX_SEARCH_PAGES; at++) {
    const result = await listSnapClerk({ page: at, limit })
    const receipt = result.items.find((item) => item.id === id)
    if (receipt) return receipt.file
    if (result.lastPage) break
  }
  throw new ApiError(404, 'This receipt could not be found.')
}

/**
 * One page of the receipts.
 */
export function useSnapClerkList(params: SnapClerkListParams = {}, options?: ReadOptions) {
  return useAccountQuery(['snapclerk', 'list', params], () => listSnapClerk(params), options)
}

/**
 * The receipts as one growing list, for a "load more" button.
 */
export function useSnapClerkInfinite(limit: number = SNAPCLERK_PAGE_SIZE, options?: ReadOptions) {
  return useAccountPages(['snapclerk', 'infinite', limit], (page) => listSnapClerk({ page, limit }), options)
}

/**
 * How many receipts the business has sent in this month.
 */
export function useSnapClerkUsage(options?: ReadOptions) {
  return useAccountQuery(['snapclerk', 'usage'], getSnapClerkUsage, options)
}
