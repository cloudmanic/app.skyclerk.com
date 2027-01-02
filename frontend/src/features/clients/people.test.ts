//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { beforeEach, describe, expect, it } from 'vitest'
import { signInForTest } from '../../test/render'
import { fail, failFields, json, mockServer, NO_CONTENT, type Handler } from '../../test/server'
import { at } from '../more/testData'
import { hasPeopleChanges, newPerson, peopleChanges, peopleDrafts, peopleProblems, personLabel, savePeople, type PersonDraft } from './people'
import { OFFLINE_ERROR } from '../../lib/api'
import { addsPeople, LEO, LOST, MAY, PEOPLE } from './testData'

const CREATE = `POST ${at('/contacts/12/people')}`
const TAKEN = 'Somebody at this client already has this email.'

/** A new row with something typed in it. */
function typed(over: Partial<PersonDraft>): PersonDraft {
  return { ...newPerson(), ...over }
}

beforeEach(() => signInForTest())

describe('newPerson', () => {
  it('gets the invoices, and has a key of its own', () => {
    expect(newPerson()).toMatchObject({ id: null, first_name: '', email: '', phone: '', invoice_to: true })
    expect(newPerson().key).not.toBe(newPerson().key)
  })
})

describe('personLabel', () => {
  it('is the name, or else the email', () => {
    expect(personLabel(LEO)).toBe('Leo Park')
    expect(personLabel({ first_name: ' ', last_name: '', email: ' leo@example.com ' })).toBe('leo@example.com')
  })
})

describe('peopleProblems', () => {
  it('passes a person with an email, a person with only a name who gets no invoices, and an empty row', () => {
    expect(peopleProblems([...peopleDrafts([LEO, MAY]), newPerson()])).toEqual({})
  })

  it('wants an email for somebody who gets the invoices', () => {
    const row = typed({ first_name: 'Leo' })
    expect(peopleProblems([row])).toEqual({ [row.key]: { field: 'email', text: 'Add an email to send invoices to this person.' } })
    expect(peopleProblems([{ ...row, invoice_to: false }])).toEqual({})
  })

  it('wants an email that looks like one, also when no invoices go to it', () => {
    const row = typed({ email: 'leo@', invoice_to: false })
    expect(peopleProblems([row])).toEqual({ [row.key]: { field: 'email', text: 'This email address does not look right.' } })
  })

  it('refuses the second of two rows with one email, in any letter case', () => {
    const second = typed({ email: ' LEO@Example.com ' })
    expect(peopleProblems([...peopleDrafts([LEO]), second])).toEqual({ [second.key]: { field: 'email', text: 'Somebody at this client already has this email.' } })
  })

  it('wants a name or an email when only a title is typed', () => {
    const row = typed({ title: 'Owner', invoice_to: false })
    expect(peopleProblems([row])).toEqual({ [row.key]: { field: 'first_name', text: 'Type a name or an email.' } })
  })
})

describe('peopleChanges', () => {
  const saved = peopleDrafts([LEO, MAY])

  it('finds nothing when nothing changed, and ignores spaces and empty new rows', () => {
    expect(hasPeopleChanges(saved, saved)).toBe(false)
    expect(hasPeopleChanges(saved, [{ ...saved[0], first_name: ' Leo ' }, saved[1], newPerson()])).toBe(false)
  })

  it('finds who was added, changed and removed', () => {
    const added = typed({ email: 'new@example.com' })
    const changed = { ...saved[0], invoice_to: false }
    expect(peopleChanges(saved, [changed, added])).toEqual({ removed: [saved[1]], changed: [changed], added: [added] })
    expect(hasPeopleChanges(saved, [changed, added])).toBe(true)
  })

  it('removes a saved person whose row was emptied', () => {
    const emptied = { ...saved[1], first_name: '', last_name: ' ' }
    expect(peopleChanges(saved, [saved[0], emptied])).toEqual({ removed: [saved[1]], changed: [], added: [] })
  })
})

describe('savePeople', () => {
  const saved = peopleDrafts([LEO, MAY])

  it('sends only the rows that changed, the removed ones first, and keeps the phone number', async () => {
    const added = typed({ email: 'new@example.com' })
    const server = mockServer({
      [`DELETE ${at('/client-people/8')}`]: NO_CONTENT,
      [`PUT ${at('/client-people/7')}`]: json({ ...LEO, title: 'Owner' }),
      [CREATE]: addsPeople(),
    })
    const result = await savePeople(12, saved, [{ ...saved[0], title: 'Owner' }, added])
    expect(server.requests.map((request) => request.method)).toEqual(['DELETE', 'PUT', 'POST'])
    expect(server.requests[1].body).toEqual({ first_name: 'Leo', last_name: 'Park', email: 'leo@example.com', title: 'Owner', phone: '555-0100', invoice_to: true })
    expect(server.requests[2].body).toMatchObject({ email: 'new@example.com', invoice_to: true, client_uuid: added.key })
    expect(result).toEqual({ saved: [{ ...saved[0], title: 'Owner' }, { ...added, id: 9 }], problems: {}, failure: '' })
  })

  it('puts a refusal under its row and still saves the others', async () => {
    const taken = typed({ email: 'taken@example.com' })
    const free = typed({ email: 'free@example.com' })
    const add = addsPeople() as Extract<Handler, (...args: never[]) => unknown>
    mockServer({ [CREATE]: (request) => ((request.body as { email: string }).email === 'taken@example.com' ? failFields({ email: TAKEN }) : add(request)) })
    const result = await savePeople(12, [], [taken, free])
    expect(result.problems).toEqual({ [taken.key]: { field: 'email', text: TAKEN } })
    expect(result.saved).toEqual([{ ...free, id: 9 }])
    expect(result.failure).toBe('')
    // The next try sends only the row that is not saved yet, with the same id as before.
    expect(peopleChanges(result.saved, [{ ...taken, email: 'other@example.com' }, { ...free, id: 9 }])).toMatchObject({ removed: [], changed: [], added: [{ key: taken.key }] })
  })

  it('stops at any other refusal and says how far it came', async () => {
    const rows = [typed({ email: 'one@example.com' }), typed({ email: 'two@example.com' }), typed({ email: 'three@example.com' })]
    let count = 0
    const server = mockServer({ [CREATE]: () => (++count === 2 ? { status: 422, body: { error: 'A client can have 50 people at most.', code: 'too_many_people' } } : { status: 201, body: { ...rows[0], id: 9, contact_id: 12 } }) })
    const result = await savePeople(12, [], rows)
    expect(server.requests).toHaveLength(2)
    expect(result).toEqual({ saved: [{ ...rows[0], id: 9 }], problems: {}, failure: 'A client can have 50 people at most.' })
  })

  it('counts somebody who is gone already as removed, and reports any other failed removal', async () => {
    const server = mockServer({ [`DELETE ${at('/client-people/8')}`]: fail('Person not found.', 404) })
    expect(await savePeople(12, saved, [saved[0]])).toEqual({ saved: [saved[0]], problems: {}, failure: '' })
    server.on({ [`DELETE ${at('/client-people/8')}`]: fail('Something broke.', 500) })
    expect(await savePeople(12, saved, [saved[0]])).toEqual({ saved, problems: {}, failure: 'Something broke.' })
  })

  it('puts a correction through after the answer to the first try was lost', async () => {
    const wrong = typed({ first_name: 'Kim', email: 'kim@wrong.example' })
    const server = mockServer({ [CREATE]: LOST })
    const first = await savePeople(12, [], [wrong])
    expect(first).toEqual({ saved: [wrong], problems: {}, failure: OFFLINE_ERROR })

    // The server has Kim after all, and answers the second try with what it has.
    server.on({ [CREATE]: { status: 200, body: { ...wrong, id: 9, contact_id: 12 } }, [`PUT ${at('/client-people/9')}`]: json({}) })
    const right = { ...wrong, email: 'kim@example.com' }
    expect(await savePeople(12, first.saved, [right])).toEqual({ saved: [{ ...right, id: 9 }], problems: {}, failure: '' })
    expect(server.requests.map((request) => request.method)).toEqual(['POST', 'POST', 'PUT'])
    expect(server.requests[1].body).toMatchObject({ client_uuid: wrong.key })
    expect(server.requests[2].body).toMatchObject({ first_name: 'Kim', email: 'kim@example.com' })
  })

  it('knows the person by id when only the correction is refused', async () => {
    const row = typed({ email: 'kim@example.com' })
    mockServer({ [CREATE]: { status: 200, body: { ...row, email: 'kim@wrong.example', id: 9, contact_id: 12 } }, [`PUT ${at('/client-people/9')}`]: failFields({ email: TAKEN }) })
    expect(await savePeople(12, [row], [row])).toEqual({ saved: [{ ...row, email: 'kim@wrong.example', id: 9 }], problems: { [row.key]: { field: 'email', text: TAKEN } }, failure: '' })
  })

  it.each([
    ['removes them when the server has them', true, ['GET', 'DELETE']],
    ['does nothing more when the server never got them', false, ['GET']],
  ])('looks for somebody whose answer was lost before it removes them, and %s', async (_what, isThere, methods) => {
    const row = typed({ email: 'kim@example.com' })
    const server = mockServer({ [PEOPLE]: json([LEO, ...(isThere ? [{ ...MAY, id: 9, client_uuid: row.key }] : [])]), [`DELETE ${at('/client-people/9')}`]: NO_CONTENT })
    expect(hasPeopleChanges([row], [])).toBe(true)
    expect(await savePeople(12, [row], [])).toEqual({ saved: [], problems: {}, failure: '' })
    expect(server.requests.map((request) => request.method)).toEqual(methods)
  })

  it('gives somebody the email that another person lets go of in the same save', async () => {
    const both = peopleDrafts([LEO, { ...MAY, email: 'may@example.com' }])
    const emails = new Map([
      [7, 'leo@example.com'],
      [8, 'may@example.com'],
    ])
    /** Saves a person, unless the other one has the email at that moment. */
    const save =
      (id: number): Handler =>
      ({ body }) => {
        const { email } = body as { email: string }
        if ([...emails].some(([other, has]) => other !== id && has === email)) return failFields({ email: TAKEN })
        emails.set(id, email)
        return json({ id })
      }
    const server = mockServer({ [`PUT ${at('/client-people/7')}`]: save(7), [`PUT ${at('/client-people/8')}`]: save(8) })
    const rows = [
      { ...both[0], email: 'may@example.com' },
      { ...both[1], email: 'new@example.com' },
    ]
    const result = await savePeople(12, both, rows)
    expect(result.problems).toEqual({})
    expect(hasPeopleChanges(result.saved, rows)).toBe(false)
    expect(server.requests.map((request) => request.path)).toEqual([at('/client-people/7'), at('/client-people/8'), at('/client-people/7')])
  })

  it('names the row of somebody who was removed meanwhile, and still saves the others', async () => {
    mockServer({ [`PUT ${at('/client-people/7')}`]: fail('Person not found.', 404), [`PUT ${at('/client-people/8')}`]: json(MAY) })
    const rows = saved.map((person) => ({ ...person, title: 'Owner' }))
    expect(await savePeople(12, saved, rows)).toEqual({ saved: [saved[0], rows[1]], problems: { 'person-7': { field: 'first_name', text: 'Person not found.' } }, failure: '' })
  })
})
