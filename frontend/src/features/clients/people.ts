//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { createClientPerson, deleteClientPerson, updateClientPerson } from '../../api/client-people'
import type { ClientPerson } from '../../api/types'
import { ApiError, errorMessage } from '../../lib/api'
import { fullName } from '../../lib/text'
import { isEmail } from '../more/forms'

/** One row of the people in the form. */
export interface PersonDraft {
  /** Names the row. For a new person it is also the `client_uuid`, so that trying again makes no second one. */
  key: string
  /** The id on the server, or null for a person who is not saved yet. */
  id: number | null
  first_name: string
  last_name: string
  email: string
  title: string
  /** Kept as the server has it. The form does not show it, but a save replaces the whole person. */
  phone: string
  invoice_to: boolean
}

/** The text fields of a row, in the order of the screen. */
export const PERSON_FIELDS = ['first_name', 'last_name', 'email', 'title'] as const

export type PersonField = (typeof PERSON_FIELDS)[number]

/** A message for each row that did not pass, by the key of the row. */
export type PeopleProblems = Record<string, { field: PersonField; text: string }>

/**
 * A row for somebody who is not typed in yet. They get the invoices unless the switch is turned off.
 */
export function newPerson(): PersonDraft {
  return { key: crypto.randomUUID(), id: null, first_name: '', last_name: '', email: '', title: '', phone: '', invoice_to: true }
}

/**
 * The rows for the people the server has.
 */
export function peopleDrafts(people: ClientPerson[]): PersonDraft[] {
  return people.map(({ id, first_name, last_name, email, title, phone, invoice_to }) => ({ key: `person-${id}`, id, first_name, last_name, email, title, phone, invoice_to }))
}

/**
 * The name a person goes by, or their email.
 */
export function personLabel(person: Pick<PersonDraft, 'first_name' | 'last_name' | 'email'>): string {
  return fullName(person.first_name, person.last_name) || person.email.trim()
}

/**
 * Says whether nothing is typed in a row. Such a row counts as not being there.
 */
function isBlank(person: PersonDraft): boolean {
  return PERSON_FIELDS.every((field) => !person[field].trim())
}

/**
 * Finds what is wrong with the rows before the server is asked, in the server's words. Of two rows with one email
 * the second gets the message.
 */
export function peopleProblems(people: PersonDraft[]): PeopleProblems {
  const problems: PeopleProblems = {}
  const emails = new Set<string>()
  for (const person of people) {
    if (isBlank(person)) continue
    const email = person.email.trim().toLowerCase()
    if (email && !isEmail(email)) problems[person.key] = { field: 'email', text: 'This email address does not look right.' }
    else if (email && emails.has(email)) problems[person.key] = { field: 'email', text: 'Somebody at this client already has this email.' }
    else if (!email && person.invoice_to) problems[person.key] = { field: 'email', text: 'Add an email to send invoices to this person.' }
    else if (!personLabel(person)) problems[person.key] = { field: 'first_name', text: 'Type a name or an email.' }
    if (email) emails.add(email)
  }
  return problems
}

/** What has to be sent to bring the server in step with the rows. */
export interface PeopleChanges {
  removed: PersonDraft[]
  changed: PersonDraft[]
  added: PersonDraft[]
}

/**
 * Compares the rows with the people as they are saved. A saved person whose row was emptied counts as removed.
 */
export function peopleChanges(saved: PersonDraft[], people: PersonDraft[]): PeopleChanges {
  const kept = people.filter((person) => !isBlank(person))
  const before = new Map(saved.map((person) => [person.id, person]))
  return {
    removed: saved.filter((person) => !kept.some((row) => row.id === person.id)),
    changed: kept.filter((person) => {
      const old = person.id === null ? undefined : before.get(person.id)
      return old !== undefined && (old.invoice_to !== person.invoice_to || PERSON_FIELDS.some((field) => old[field].trim() !== person[field].trim()))
    }),
    added: kept.filter((person) => person.id === null),
  }
}

/**
 * Says whether the rows differ from the people as they are saved.
 */
export function hasPeopleChanges(saved: PersonDraft[], people: PersonDraft[]): boolean {
  const { removed, changed, added } = peopleChanges(saved, people)
  return removed.length + changed.length + added.length > 0
}

/** How far a save of the people came. */
export interface PeopleResult {
  /** The people as the server has them now. The next save starts from here, so nothing is sent twice. */
  saved: PersonDraft[]
  /** The refusals that belong under a row. */
  problems: PeopleProblems
  /** A refusal that belongs under the form, or an empty text. */
  failure: string
}

/**
 * Returns the field of a row that a refusal is about, or null when it is about something else.
 */
function refusedField(error: unknown): PersonField | null {
  if (!(error instanceof ApiError)) return null
  return PERSON_FIELDS.find((field) => error.fields[field]) ?? null
}

/**
 * Sends the rows that changed, one at a time. People are removed first, so that somebody else can have their email. A
 * row that is refused does not stop the others; anything else that goes wrong does.
 */
export async function savePeople(contactId: number, before: PersonDraft[], people: PersonDraft[]): Promise<PeopleResult> {
  const { removed, changed, added } = peopleChanges(before, people)
  const problems: PeopleProblems = {}
  let saved = before
  try {
    for (const person of removed) {
      await removePerson(Number(person.id))
      saved = saved.filter((old) => old.id !== person.id)
    }
    for (const person of [...changed, ...added]) {
      try {
        const { id } = person.id === null ? await createClientPerson(contactId, person, person.key) : await updateClientPerson(person.id, person)
        saved = [...saved.filter((old) => old.id !== id), { ...person, id }]
      } catch (error) {
        const field = refusedField(error)
        if (!field) throw error
        problems[person.key] = { field, text: (error as ApiError).fields[field] }
      }
    }
  } catch (error) {
    return { saved, problems, failure: errorMessage(error) }
  }
  return { saved, problems, failure: '' }
}

/**
 * Removes a person. Somebody who is gone already is what was asked for.
 */
async function removePerson(id: number): Promise<void> {
  try {
    await deleteClientPerson(id)
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error
  }
}
