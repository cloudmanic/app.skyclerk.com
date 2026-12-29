//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { SnapClerk } from '../../api/types'
import type { PenTone } from '../../design/marks'
import type { PenSignKind } from '../../design/pen'
import { formatDateBrief, formatTime, isToday, parseMoment } from '../../lib/dates'

/** Where a receipt stands: still being read, filed in the ledger, or turned down. */
export type ReceiptState = 'pending' | 'processed' | 'rejected'

/** How a state is written on screen: the pen mark in front of a row and the word in pen after it. */
export interface Stamp {
  word: string
  tone: PenTone
  sign: PenSignKind
  /** A CSS colour for the mark. */
  signColor: string
}

const STAMPS: Record<ReceiptState, Stamp> = {
  pending: { word: 'Pending', tone: 'blue', sign: 'wait', signColor: 'var(--ink)' },
  processed: { word: 'Processed', tone: 'green', sign: 'tick', signColor: 'var(--money-in)' },
  rejected: { word: 'Rejected', tone: 'red', sign: 'cross', signColor: 'var(--money-out)' },
}

const EXPLANATIONS: Record<ReceiptState, string> = {
  pending: 'We are reading this one. It goes into your ledger as soon as we are done.',
  processed: 'Filed in your ledger, with the receipt attached.',
  rejected: 'We could not read enough to file it. Lay it flat in good light and snap it again, or add the expense yourself.',
}

/**
 * Reads the server's status word. A word this app does not know counts as still being read, because
 * nothing has been filed or turned down as far as the user can tell.
 */
export function receiptState(status: string | null | undefined): ReceiptState {
  const word = (status ?? '').trim().toLowerCase()
  if (word === 'processed') return 'processed'
  if (word === 'rejected') return 'rejected'
  return 'pending'
}

/**
 * Returns the mark and the word for a state.
 */
export function stampOf(state: ReceiptState): Stamp {
  return STAMPS[state]
}

/**
 * Says what a state means and what happens next.
 */
export function explanationOf(state: ReceiptState): string {
  return EXPLANATIONS[state]
}

/**
 * The first line of a receipt: who was paid once that is known, and until then what is going on.
 */
export function receiptTitle(receipt: Pick<SnapClerk, 'status' | 'contact'>): string {
  const state = receiptState(receipt.status)
  if (state === 'pending') return 'Being read'
  if (state === 'rejected') return 'Could not be filed'
  return receipt.contact.trim() || 'Receipt'
}

/**
 * Writes the day a receipt was sent: "today", "Dec 15", or "Dec 15, 2025" for another year.
 */
export function sentDay(createdAt: string | null | undefined, now: Date = new Date()): string {
  const date = parseMoment(createdAt)
  if (!date) return ''
  return isToday(date, now) ? 'today' : formatDateBrief(date, now)
}

/**
 * The second line of a receipt, such as "Dec 15 · Office Supplies". A receipt that is not filed says
 * "Snapped", and names who was paid when the sender told us, since its first line is taken by its state.
 */
export function receiptMeta(receipt: Pick<SnapClerk, 'status' | 'contact' | 'category' | 'created_at'>, now: Date = new Date()): string {
  const day = sentDay(receipt.created_at, now)
  const isFiled = receiptState(receipt.status) === 'processed'
  // The day opens the line of a filed receipt, so "today" gets its capital there.
  const when = !day ? '' : isFiled ? day.charAt(0).toUpperCase() + day.slice(1) : `Snapped ${day}`
  return [when, isFiled ? '' : receipt.contact.trim(), receipt.category.trim()].filter(Boolean).join(' · ')
}

/**
 * Splits the server's comma-separated labels into names, without blanks or repeats.
 */
export function labelNames(labels: string | null | undefined): string[] {
  const names = (labels ?? '').split(',').map((name) => name.trim())
  return [...new Set(names.filter(Boolean))]
}

/**
 * Writes a moment of a receipt's life, such as "Dec 22 at 11:30 AM". Returns nothing for the server's
 * "never", which it writes as a date in year 1.
 */
export function receiptMoment(value: string | null | undefined, now: Date = new Date()): string | null {
  const date = parseMoment(value)
  if (!date || date.getFullYear() < 1900) return null
  return `${formatDateBrief(date, now)} at ${formatTime(date)}`
}

/**
 * Says whether a receipt became an entry that can be opened.
 */
export function hasEntry(receipt: Pick<SnapClerk, 'status' | 'ledger_id'>): boolean {
  return receiptState(receipt.status) === 'processed' && receipt.ledger_id > 0
}

/**
 * Says whether a place was saved with the receipt.
 */
export function hasPlace(receipt: Pick<SnapClerk, 'lat' | 'lon'>): boolean {
  return Boolean(receipt.lat?.trim() && receipt.lon?.trim())
}
