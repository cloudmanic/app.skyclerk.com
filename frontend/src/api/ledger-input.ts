//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { ApiError } from '../lib/api'
import { parseDay, toDayString, toServerDate } from '../lib/dates'
import { categoryCode, categoryKind, type CategoryKind, type CategoryType, type Contact, type LedgerEntry } from './types'

/** What a form knows about an entry. `ledgerBody` turns it into what the server takes. */
export interface LedgerInput {
  /** Money in or money out. It alone decides the sign of the amount. */
  kind: CategoryKind
  /** How much, above zero. */
  amount: number
  /** The day of the entry: "2026-12-23", or a date. */
  date: string | Date
  note?: string
  /** A stored contact with its id, or only the name of one to find or add. */
  contact: Partial<Contact>
  /** The category's own kind is used when it has one, and the entry's kind when it does not. */
  category: { id?: number; name: string; type?: CategoryType }
  /** Each label is found by its name, or added when the name is new. */
  labels?: { id?: number; name: string }[]
  /** Files already uploaded. Only their ids are used. */
  files?: { id: number }[]
  lat?: number
  lon?: number
  /** Who made the entry. Needed on a save, where `ledgerInputFrom` fills it in. */
  addedById?: number
}

/** An entry exactly as the server takes it. */
export interface LedgerBody {
  id?: number
  added_by_id?: number
  /** A full moment, such as "2026-12-23T20:00:00.000Z". The server refuses a bare day. */
  date: string
  /** Below zero for an expense. */
  amount: number
  note: string
  lat: number
  lon: number
  contact: { id?: number; name: string; first_name: string; last_name: string; email: string }
  category: { id?: number; name: string; type: '1' | '2' }
  labels: { id?: number; name: string }[]
  files: { id: number }[]
}

/**
 * Builds the contact of an entry's body. The server writes these four fields onto the stored contact on
 * every save, so all four always go, as they are now.
 */
export function ledgerContact(contact: Partial<Contact>): LedgerBody['contact'] {
  const body: LedgerBody['contact'] = {
    name: (contact.name ?? '').trim(),
    first_name: (contact.first_name ?? '').trim(),
    last_name: (contact.last_name ?? '').trim(),
    email: (contact.email ?? '').trim(),
  }
  if (contact.id) body.id = contact.id
  return body
}

/**
 * Leaves out a property that has no id yet, so the server looks the thing up by its name.
 */
function withId<Body extends object>(id: number | undefined, body: Body): Body & { id?: number } {
  return id ? { id, ...body } : body
}

/**
 * Builds the exact body the server takes to add or save an entry. Pass the entry's id to save one.
 * Throws an `ApiError` with a message for each field that is missing, in the shape the server's own
 * refusals have, so a form shows both the same way.
 */
export function ledgerBody(input: LedgerInput, id?: number): LedgerBody {
  const fields: Record<string, string> = {}
  const day = input.date instanceof Date ? toDayString(input.date) : input.date
  const date = day ? toServerDate(day) : null
  if (!date) fields.date = 'Please choose a date.'
  // The kind alone sets the sign, so a typed minus cannot turn an expense into income.
  const amount = Math.round(Math.abs(Number(input.amount)) * 100) / 100
  if (!Number.isFinite(amount) || amount === 0) fields.amount = 'Please enter an amount above zero.'
  const contact = ledgerContact(input.contact)
  if (!contact.name && !(contact.first_name && contact.last_name)) fields.contact = 'Please choose a contact.'
  const categoryName = (input.category?.name ?? '').trim()
  if (!categoryName) fields.category = 'Please choose a category.'
  if (Object.keys(fields).length > 0) throw new ApiError(400, Object.values(fields)[0], fields)

  const kind = input.category.type ? categoryKind(input.category.type) : input.kind
  const labels = (input.labels ?? []).map((label) => withId(label.id, { name: label.name.trim() })).filter((label) => label.name)
  const body: LedgerBody = {
    date: date as string,
    amount: input.kind === 'expense' ? -amount : amount,
    note: (input.note ?? '').trim(),
    lat: input.lat ?? 0,
    lon: input.lon ?? 0,
    contact,
    category: withId(input.category.id, { name: categoryName, type: categoryCode(kind) }),
    labels,
    files: (input.files ?? []).map((file) => ({ id: file.id })),
  }
  if (id) {
    // The server saves the entry named in the body, and stores whoever the body says made it.
    body.id = id
    body.added_by_id = input.addedById ?? 0
  }
  return body
}

/**
 * Turns a stored entry into what a form edits. Everything the server would otherwise forget on a save
 * (the labels, the files, the place, who made it) is carried along.
 */
export function ledgerInputFrom(entry: LedgerEntry): LedgerInput {
  return {
    kind: entry.amount > 0 ? 'income' : 'expense',
    amount: Math.abs(entry.amount),
    date: toDayString(parseDay(entry.date) ?? new Date()),
    note: entry.note,
    contact: entry.contact,
    category: entry.category,
    labels: entry.labels,
    files: entry.files,
    lat: entry.lat,
    lon: entry.lon,
    addedById: entry.added_by_id,
  }
}
