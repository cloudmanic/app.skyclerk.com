//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

/**
 * Where one receipt is on its way to the server. Sending takes two calls: `uploading` stores the file and
 * `filing` makes the receipt from it.
 */
export type UploadStatus = 'ready' | 'uploading' | 'filing' | 'done' | 'failed'

/** One chosen file and how its sending is going. */
export interface UploadItem<Source = File> {
  key: number
  file: Source
  status: UploadStatus
  /** Why it failed, fit to show. */
  error: string | null
  /** The stored file's id once the first call is through, so trying again does not store the file twice. */
  fileId: number | null
}

/** Every chosen file, and the key the next one gets. */
export interface UploadState<Source = File> {
  items: Array<UploadItem<Source>>
  nextKey: number
}

/** What can happen to the list of chosen files. */
export type UploadAction<Source = File> =
  | { type: 'add'; files: Source[] }
  | { type: 'remove'; key: number }
  | { type: 'start'; key: number }
  | { type: 'stored'; key: number; fileId: number }
  | { type: 'done'; key: number }
  | { type: 'failed'; key: number; error: string }

/** How many files are in each state. */
export interface UploadTally {
  total: number
  ready: number
  /** Being sent right now. */
  busy: number
  done: number
  failed: number
}

/** What the sheet is doing as a whole, which decides its buttons. */
export type UploadPhase = 'empty' | 'choosing' | 'sending' | 'settled'

/**
 * Returns a list with no files in it.
 */
export function noUploads<Source = File>(): UploadState<Source> {
  return { items: [], nextKey: 1 }
}

/**
 * Says whether a file is on its way right now.
 */
export function isBusy(status: UploadStatus): boolean {
  return status === 'uploading' || status === 'filing'
}

/**
 * Changes one item and leaves the others as they are.
 */
function change<Source>(state: UploadState<Source>, key: number, edit: (item: UploadItem<Source>) => UploadItem<Source>): UploadState<Source> {
  return { ...state, items: state.items.map((item) => (item.key === key ? edit(item) : item)) }
}

/**
 * Applies one event to the list of chosen files. An event that makes no sense for an item's state, such
 * as "done" for a file that already failed, is ignored, because answers from the server can arrive late.
 */
export function uploadReducer<Source = File>(state: UploadState<Source>, action: UploadAction<Source>): UploadState<Source> {
  switch (action.type) {
    case 'add': {
      const added = action.files.map((file, index): UploadItem<Source> => ({ key: state.nextKey + index, file, status: 'ready', error: null, fileId: null }))
      return { items: [...state.items, ...added], nextKey: state.nextKey + added.length }
    }
    case 'remove':
      return { ...state, items: state.items.filter((item) => item.key !== action.key || isBusy(item.status)) }
    case 'start':
      return change(state, action.key, (item) =>
        item.status === 'ready' || item.status === 'failed' ? { ...item, status: item.fileId === null ? 'uploading' : 'filing', error: null } : item,
      )
    case 'stored':
      return change(state, action.key, (item) => (item.status === 'uploading' ? { ...item, status: 'filing', fileId: action.fileId } : item))
    case 'done':
      return change(state, action.key, (item) => (isBusy(item.status) ? { ...item, status: 'done', error: null } : item))
    case 'failed':
      return change(state, action.key, (item) => (isBusy(item.status) ? { ...item, status: 'failed', error: action.error } : item))
  }
}

/**
 * Counts the files in each state.
 */
export function tallyUploads(items: Array<Pick<UploadItem<unknown>, 'status'>>): UploadTally {
  const tally: UploadTally = { total: items.length, ready: 0, busy: 0, done: 0, failed: 0 }
  for (const item of items) {
    if (isBusy(item.status)) tally.busy += 1
    else tally[item.status as 'ready' | 'done' | 'failed'] += 1
  }
  return tally
}

/**
 * Says what the sheet is doing: nothing chosen, files waiting for Send, files on their way, or all
 * answered with at least one sent or failed.
 */
export function uploadPhase(tally: UploadTally): UploadPhase {
  if (tally.total === 0) return 'empty'
  if (tally.busy > 0) return 'sending'
  if (tally.done > 0 || tally.failed > 0) return 'settled'
  return 'choosing'
}

/**
 * The words on the Send button: "Send" for one receipt, "Send 3 receipts" for more.
 */
export function sendLabel(count: number): string {
  return count > 1 ? `Send ${count} receipts` : 'Send'
}

/**
 * The notice after receipts went through, such as "3 receipts sent in. We will read them now."
 */
export function sentWords(count: number): string {
  return count === 1 ? 'Receipt sent in. We will read it now.' : `${count} receipts sent in. We will read them now.`
}

/**
 * What a row says while its file is on the way.
 */
export function busyWords(status: UploadStatus): string {
  return status === 'filing' ? 'Filing…' : 'Uploading…'
}
