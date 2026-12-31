//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { UPLOAD_TYPES } from '../../api/files'
import type { StoredFile } from '../../api/types'

/** One file of the entry in the editor: one it already has, or one on its way to the server. */
export interface UploadItem {
  /** Tells the items apart on screen. It never changes for an item. */
  key: string
  name: string
  pdf: boolean
  /** A picture made in the browser, shown until the server has made its own. */
  preview?: string
  /** The file as it was chosen. Only a file chosen in this editor has one, and it can be looked at without the server. */
  source?: File
  /** `waiting` for its turn, `sending`, `saved` on the server, or `failed` with a reason. */
  status: 'waiting' | 'sending' | 'saved' | 'failed'
  /** The stored file, once it is saved. */
  file?: StoredFile
  /** Why it failed. */
  problem?: string
  /** True when another try can help, because the server never got to judge the file. */
  retryable?: boolean
}

/** What can happen to the list of files. */
export type UploadAction =
  | { type: 'add'; items: UploadItem[] }
  | { type: 'sending'; key: string }
  | { type: 'saved'; key: string; file: StoredFile }
  | { type: 'failed'; key: string; problem: string; retryable: boolean }
  | { type: 'retry'; key: string }
  | { type: 'remove'; key: string }

/**
 * Says whether a file name or kind is a PDF.
 */
export function isPdf(file: { name: string; type: string }): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
}

/**
 * Says whether a file is a picture the browser can show by itself.
 */
export function isPicture(file: { name: string; type: string }): boolean {
  return file.type.startsWith('image/') || /\.(jpe?g|png|gif)$/i.test(file.name)
}

/**
 * Starts the list with the files an entry already has.
 */
export function savedItems(files: StoredFile[]): UploadItem[] {
  return files.map((file) => ({ key: `saved-${file.id}`, name: file.name, pdf: isPdf(file), status: 'saved', file }))
}

/**
 * Applies one change to the list of files. A change to a file that was taken off in the meantime does nothing.
 */
export function uploadsReducer(items: UploadItem[], action: UploadAction): UploadItem[] {
  /** Changes the one item the action names. */
  const change = (key: string, edit: (item: UploadItem) => UploadItem) => items.map((item) => (item.key === key ? edit(item) : item))
  switch (action.type) {
    case 'add':
      return [...items, ...action.items]
    case 'sending':
      return change(action.key, (item) => ({ ...item, status: 'sending', problem: undefined }))
    case 'saved':
      return change(action.key, (item) => ({ ...item, status: 'saved', file: action.file, name: action.file.name || item.name, problem: undefined, retryable: false }))
    case 'failed':
      return change(action.key, (item) => ({ ...item, status: 'failed', problem: action.problem, retryable: action.retryable }))
    case 'retry':
      return change(action.key, (item) => ({ ...item, status: 'waiting', problem: undefined, retryable: false }))
    case 'remove':
      return items.filter((item) => item.key !== action.key)
  }
}

/**
 * Returns the files the server has, in the order they are listed. These are what a save attaches.
 */
export function storedFiles(items: UploadItem[]): StoredFile[] {
  return items.flatMap((item) => (item.status === 'saved' && item.file ? [item.file] : []))
}

/**
 * Says whether anything is still on its way.
 */
export function isSending(items: UploadItem[]): boolean {
  return items.some((item) => item.status === 'waiting' || item.status === 'sending')
}

/**
 * Returns the files that did not arrive.
 */
export function failedItems(items: UploadItem[]): UploadItem[] {
  return items.filter((item) => item.status === 'failed')
}

/**
 * Returns the files of a drop or a pick. A dropped folder comes without a kind and without bytes, and is left out.
 */
export function pickedFiles(list: FileList | File[] | null | undefined): File[] {
  return [...(list ?? [])].filter((file) => file.size > 0 || file.type !== '')
}

/**
 * Turns a picture of a kind the server refuses, such as WebP or HEIC, into a JPEG when the browser can read
 * it. Every other file is returned as it is, and the upload decides what to say about it.
 */
export async function acceptedFile(file: File): Promise<File> {
  const type = file.type.toLowerCase()
  if (!type.startsWith('image/') || UPLOAD_TYPES.includes(type) || typeof createImageBitmap !== 'function') return file
  try {
    const picture = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    canvas.width = picture.width
    canvas.height = picture.height
    const pen = canvas.getContext('2d')
    if (!pen) return file
    pen.drawImage(picture, 0, 0)
    picture.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    if (!blob) return file
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'picture'}.jpeg`, { type: 'image/jpeg' })
  } catch {
    return file
  }
}
