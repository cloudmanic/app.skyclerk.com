//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { createClientPerson, deleteClientPerson, listClientPeople, updateClientPerson } from '../../api/client-people'
import type { ClientPerson } from '../../api/types'
import { ApiError, errorMessage } from '../../lib/api'
import { fullName } from '../../lib/text'
import { isEmail } from '../more/forms'

/** One row of the people in the form. */
export interface PersonDraft {
  /** Names the row. For a new person it is also the `client_uuid`, so that trying again makes no second one. */
  key: string
  /**
   * The id on the server, or null for a person who is not saved yet. Among the saved people null is somebody who was
   * sent while no answer came, so nobody knows if the server has them.
   */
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

/**
 * Says whether two versions of a person are the same to somebody who looks at the form.
 */
function isSamePerson(one: Pick<PersonDraft, PersonField | 'invoice_to'>, other: Pick<PersonDraft, PersonField | 'invoice_to'>): boolean {
  return one.invoice_to === other.invoice_to && PERSON_FIELDS.every((field) => one[field].trim() === other[field].trim())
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
  const before = new Map(saved.map((person) => [person.key, person]))
  return {
    removed: saved.filter((person) => !kept.some((row) => row.key === person.key)),
    changed: kept.filter((person) => {
      const old = person.id === null ? undefined : before.get(person.key)
      return old !== undefined && !isSamePerson(old, person)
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
 * Returns the message for under a row, or null when the refusal is not about the row.
 */
function rowProblem(error: unknown, person: PersonDraft): PeopleProblems[string] | null {
  if (!(error instanceof ApiError)) return null
  // Somebody else removed this person while the form was open.
  if (error.status === 404 && person.id !== null) return { field: 'first_name', text: error.message }
  const field = PERSON_FIELDS.find((name) => error.fields[name])
  return field ? { field, text: error.fields[field] } : null
}

/**
 * Sends the rows that changed, one at a time. People are removed first, so that somebody else can have their email. A
 * row that is refused does not stop the others; anything else that goes wrong does.
 */
export async function savePeople(contactId: number, before: PersonDraft[], people: PersonDraft[]): Promise<PeopleResult> {
  const { removed, changed, added } = peopleChanges(before, people)
  const problems: PeopleProblems = {}
  let saved = before

  /** Notes how the server has a person now. */
  function keep(person: PersonDraft) {
    saved = [...saved.filter((old) => old.key !== person.key), person]
  }

  /** Adds a person and returns the row with its id. */
  async function add(person: PersonDraft): Promise<PersonDraft> {
    try {
      const stored = await createClientPerson(contactId, person, person.key)
      keep({ ...peopleDrafts([stored])[0], key: person.key })
      return { ...person, id: stored.id }
    } catch (error) {
      const isRefused = error instanceof ApiError && error.status >= 400 && error.status < 500
      if (!isRefused) keep(person)
      throw error
    }
  }

  /** Brings the server in step with one row. */
  async function send(person: PersonDraft) {
    const row = person.id === null ? await add(person) : person
    // A repeated add answers with the person as they were sent the first time, which can be before a correction.
    if (!saved.some((old) => old.key === row.key && isSamePerson(old, row))) await updateClientPerson(Number(row.id), row)
    keep(row)
  }

  try {
    for (const person of removed) {
      await removePerson(contactId, person)
      saved = saved.filter((old) => old.key !== person.key)
    }
    // An email can be free only after another row let go of it, so those rows get another turn while others get through.
    let waiting = [...changed, ...added]
    for (let sent = -1; sent !== 0 && waiting.length > 0; ) {
      const again: PersonDraft[] = []
      sent = 0
      for (const person of waiting) {
        try {
          await send(person)
          delete problems[person.key]
          sent++
        } catch (error) {
          const problem = rowProblem(error, person)
          if (!problem) throw error
          problems[person.key] = problem
          if (problem.field === 'email') again.push(person)
        }
      }
      waiting = again
    }
  } catch (error) {
    return { saved, problems, failure: errorMessage(error) }
  }
  return { saved, problems, failure: '' }
}

/**
 * Removes a person. Somebody who is gone already is what was asked for. Without an id it first looks if the server has
 * them.
 */
async function removePerson(contactId: number, person: PersonDraft): Promise<void> {
  const id = person.id ?? (await listClientPeople(contactId)).find((stored) => stored.client_uuid === person.key)?.id
  if (id === undefined) return
  try {
    await deleteClientPerson(id)
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error
  }
}
