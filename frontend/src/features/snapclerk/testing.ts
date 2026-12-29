//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { vi } from 'vitest'
import type { SnapClerk, StoredFile } from '../../api/types'

/** A receipt's file as the server sends one, for tests. The links carry the file's id so tests can tell them apart. */
export function receiptFile(id: number, overrides: Partial<StoredFile> = {}): StoredFile {
  return { id, account_id: 1, name: `receipt-${id}.jpg`, type: 'image/jpeg', size: 183_422, url: `https://cdn.test/${id}.jpg?sig=1`, thumb_600_by_600_url: `https://cdn.test/${id}_thumb.jpg?sig=1`, ...overrides }
}

/** A receipt that is still being read, as the server sends one, for tests. */
export function pendingReceipt(id: number, overrides: Partial<SnapClerk> = {}): SnapClerk {
  return {
    id,
    account_id: 1,
    added_by_id: 7,
    status: 'Pending',
    file_id: 9000 + id,
    file: receiptFile(9000 + id),
    ledger_id: 0,
    amount: 0,
    contact: '',
    category: '',
    labels: '',
    note: '',
    lat: '',
    lon: '',
    created_at: new Date(2026, 11, 22, 11, 30).toISOString(),
    processed_at: '0001-01-01T00:00:00Z',
    ...overrides,
  }
}

/** A receipt that became an entry, for tests. */
export function processedReceipt(id: number, overrides: Partial<SnapClerk> = {}): SnapClerk {
  return pendingReceipt(id, {
    status: 'Processed',
    ledger_id: 500 + id,
    amount: -63.18,
    contact: 'Office Depot',
    category: 'Office Supplies',
    labels: 'Travel, Tax Deductible',
    processed_at: new Date(2026, 11, 23, 9, 15).toISOString(),
    ...overrides,
  })
}

/** A receipt that could not be read, for tests. */
export function rejectedReceipt(id: number, overrides: Partial<SnapClerk> = {}): SnapClerk {
  return pendingReceipt(id, { status: 'Rejected', processed_at: new Date(2026, 11, 23, 9, 15).toISOString(), ...overrides })
}

/**
 * Makes the browser's media queries answer as a test needs: every query in the list matches, no other does.
 */
export function stubMedia(...matching: string[]) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: matching.includes(query), media: query, addEventListener() {}, removeEventListener() {} })),
  )
}

/** The day the tests pretend it is, a week after the fixtures' receipts were sent. */
export const TEST_NOW = new Date(2026, 11, 29, 15, 0)

/**
 * Stops the calendar on `TEST_NOW`, so dates on screen read the same whenever the tests run. Timers keep
 * running, because clicks and waits in tests need them.
 */
export function freezeToday() {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(TEST_NOW)
}

/** Makes a small file of a kind, for upload tests. */
export function testFile(name: string, type: string, size = 1200): File {
  return new File([new Uint8Array(size)], name, { type, lastModified: 1_700_000_000_000 })
}
