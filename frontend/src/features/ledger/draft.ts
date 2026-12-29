//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { ledgerBody, type LedgerInput } from '../../api/ledger'
import { categoryKind, type Category, type Contact, type Label, type LedgerEntry } from '../../api/types'
import type { EntryType } from '../../app/shell-context'
import { ApiError, errorMessage } from '../../lib/api'
import { parseDay, toDayString } from '../../lib/dates'
import { decimalSeparator, parseAmount } from '../../lib/money'

/** What the editor's form holds while an entry is typed in. The files are kept beside it, by the uploads. */
export interface EntryDraft {
  /** Money in or money out. It alone decides the sign of the saved amount. */
  type: EntryType
  /** The amount as typed, without a sign. */
  amountText: string
  contact: Contact | null
  category: Category | null
  /** The day, as "2026-12-23". */
  day: string
  labels: Label[]
  note: string
}

/** The fields of the form that can show a message, in the order they stand in it. */
export const PROBLEM_FIELDS = ['amount', 'contact', 'category', 'date'] as const

/** One of those fields. The names are the server's. */
export type ProblemField = (typeof PROBLEM_FIELDS)[number]

/** The message under each field that did not pass. */
export type Problems = Partial<Record<ProblemField, string>>

/**
 * Starts a new entry of a type, dated today.
 */
export function newDraft(type: EntryType, today: Date = new Date()): EntryDraft {
  return { type, amountText: '', contact: null, category: null, day: toDayString(today), labels: [], note: '' }
}

/**
 * Writes a stored amount for the amount field: no sign, no grouping, two decimals, the account's decimal mark.
 */
export function amountText(amount: number, locale: string): string {
  return Math.abs(amount).toFixed(2).replace('.', decimalSeparator(locale))
}

/**
 * Fills the form from a stored entry. An expense is edited as a number above zero.
 */
export function draftFromEntry(entry: LedgerEntry, locale: string): EntryDraft {
  return {
    type: entry.amount > 0 ? 'income' : 'expense',
    amountText: amountText(entry.amount, locale),
    contact: entry.contact?.id ? entry.contact : null,
    category: entry.category?.name ? entry.category : null,
    day: toDayString(parseDay(entry.date) ?? new Date()),
    labels: entry.labels ?? [],
    note: entry.note ?? '',
  }
}

/**
 * Changes the type. A category of the other kind cannot stay, because the server would file the entry
 * under it all the same.
 */
export function withType(draft: EntryDraft, type: EntryType): EntryDraft {
  const fits = draft.category !== null && categoryKind(draft.category.type) === type
  return { ...draft, type, category: fits ? draft.category : null }
}

/** What the form does not hold but a save must carry. */
interface SaveExtras {
  /** The account's number format, which decides how "1.234" is read. */
  locale: string
  /** The files that are on the server now. */
  files: { id: number }[]
  /** The entry being edited. Its place and its maker are sent back as they are. */
  entry?: LedgerEntry | null
}

/**
 * Builds what the server calls need from the form. Everything is sent on every save, because the server
 * replaces the labels and the files with what it is given.
 */
export function draftInput(draft: EntryDraft, { locale, files, entry }: SaveExtras): LedgerInput {
  return {
    kind: draft.type,
    amount: parseAmount(draft.amountText, locale),
    date: draft.day,
    note: draft.note,
    contact: draft.contact ?? {},
    category: draft.category ?? { name: '' },
    labels: draft.labels.map((label) => ({ id: label.id, name: label.name })),
    files: files.map((file) => ({ id: file.id })),
    lat: entry?.lat ?? 0,
    lon: entry?.lon ?? 0,
    addedById: entry?.added_by_id,
  }
}

/**
 * Sorts an error into the fields of the form. `rest` is what belongs to no field and is shown on its own.
 */
export function readProblems(error: unknown): { fields: Problems; rest: string | null } {
  const fields: Problems = {}
  if (!(error instanceof ApiError)) return { fields, rest: errorMessage(error) }
  const others: string[] = []
  for (const [key, text] of Object.entries(error.fields)) {
    if ((PROBLEM_FIELDS as readonly string[]).includes(key)) fields[key as ProblemField] = text
    else others.push(text)
  }
  const found = Object.keys(fields).length > 0
  if (others.length === 0 && !found) others.push(errorMessage(error))
  return { fields, rest: others.length > 0 ? others.join(' ') : null }
}

/**
 * Checks the form before anything is sent, with the same check the save itself runs.
 */
export function draftProblems(input: LedgerInput): Problems {
  try {
    ledgerBody(input)
    return {}
  } catch (error) {
    return readProblems(error).fields
  }
}

/**
 * Returns the first field with a message, to bring it into view.
 */
export function firstProblem(problems: Problems): ProblemField | null {
  return PROBLEM_FIELDS.find((field) => problems[field]) ?? null
}

/**
 * Boils the form down to what a save would change, so two states can be compared.
 */
function fingerprint(draft: EntryDraft, fileIds: number[]): string {
  return JSON.stringify([
    draft.type,
    draft.amountText.trim(),
    draft.contact?.id ?? 0,
    draft.category?.id ?? 0,
    draft.day,
    draft.labels.map((label) => label.id).sort((a, b) => a - b),
    draft.note.trim(),
    [...fileIds].sort((a, b) => a - b),
  ])
}

/**
 * Says whether closing the editor now would lose something the user did.
 */
export function hasChanges(draft: EntryDraft, fileIds: number[], initial: EntryDraft, initialFileIds: number[]): boolean {
  return fingerprint(draft, fileIds) !== fingerprint(initial, initialFileIds)
}

/** What a new contact's short form holds. */
export interface ContactDraft {
  name: string
  first_name: string
  last_name: string
  email: string
}

/**
 * Says what is missing from a new contact, or nothing when it can be saved. The server wants a company,
 * or both a first and a last name.
 */
export function contactProblem(contact: ContactDraft): string | null {
  if (contact.name.trim()) return null
  if (contact.first_name.trim() && contact.last_name.trim()) return null
  return 'Enter a company name, or a first and a last name.'
}
