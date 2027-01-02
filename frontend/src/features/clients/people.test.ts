//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { beforeEach, describe, expect, it } from 'vitest'
import { signInForTest } from '../../test/render'
import { fail, failFields, json, mockServer, NO_CONTENT } from '../../test/server'
import { at } from '../more/testData'
import { hasPeopleChanges, newPerson, peopleChanges, peopleDrafts, peopleProblems, personLabel, savePeople, type PersonDraft } from './people'
import { LEO, MAY } from './testData'

const CREATE = `POST ${at('/contacts/12/people')}`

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
      [CREATE]: { status: 201, body: { ...MAY, id: 9, email: 'new@example.com' } },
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
    mockServer({
      [CREATE]: (request) => ((request.body as { email: string }).email === 'taken@example.com' ? failFields({ email: 'Somebody at this client already has this email.' }) : { status: 201, body: { ...MAY, id: 9 } }),
    })
    const result = await savePeople(12, [], [taken, free])
    expect(result.problems).toEqual({ [taken.key]: { field: 'email', text: 'Somebody at this client already has this email.' } })
    expect(result.saved).toEqual([{ ...free, id: 9 }])
    expect(result.failure).toBe('')
    // The next try sends only the row that is not saved yet, with the same id as before.
    expect(peopleChanges(result.saved, [{ ...taken, email: 'other@example.com' }, { ...free, id: 9 }])).toMatchObject({ removed: [], changed: [], added: [{ key: taken.key }] })
  })

  it('stops at any other refusal and says how far it came', async () => {
    const rows = [typed({ email: 'one@example.com' }), typed({ email: 'two@example.com' }), typed({ email: 'three@example.com' })]
    let count = 0
    const server = mockServer({ [CREATE]: () => (++count === 2 ? { status: 400, body: { error: 'A client can have up to 50 people.', code: 'too_many_people' } } : { status: 201, body: { ...MAY, id: 9 } }) })
    const result = await savePeople(12, [], rows)
    expect(server.requests).toHaveLength(2)
    expect(result).toEqual({ saved: [{ ...rows[0], id: 9 }], problems: {}, failure: 'A client can have up to 50 people.' })
  })

  it('counts somebody who is gone already as removed, and reports any other failed removal', async () => {
    const server = mockServer({ [`DELETE ${at('/client-people/8')}`]: fail('Person not found.', 404) })
    expect(await savePeople(12, saved, [saved[0]])).toEqual({ saved: [saved[0]], problems: {}, failure: '' })
    server.on({ [`DELETE ${at('/client-people/8')}`]: fail('Something broke.', 500) })
    expect(await savePeople(12, saved, [saved[0]])).toEqual({ saved, problems: {}, failure: 'Something broke.' })
  })
})
