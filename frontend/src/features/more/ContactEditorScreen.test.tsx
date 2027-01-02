//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Contact } from '../../api/types'
import { renderScreen } from '../../test/render'
import { fail, failFields, json, mockServer, NO_CONTENT, type Handler, type Reply } from '../../test/server'
import { ACME, addsPeople, LEO, LOST, MAY, PEOPLE } from '../clients/testData'
import { NAME_REQUIRED } from './contactForm'
import { ContactEditorScreen } from './ContactEditorScreen'
import { at, makeContact, ME_MEMBER, meRoute, SAM_OWNS } from './testData'

const CREATE = `POST ${at('/contacts')}`
const ONE = `GET ${at('/contacts/12')}`
const UPDATE = `PUT ${at('/contacts/12')}`
const DELETE = `DELETE ${at('/contacts/12')}`
const ADD_PERSON = `POST ${at('/contacts/12/people')}`

/** What is typed into each field of the form, by its label. */
const TYPED: Record<string, string> = {
  Company: 'Bluebird Coffee',
  'First name': 'Ana',
  'Last name': 'Ruiz',
  Email: 'ana@bluebird.example',
  Phone: '555-0100',
  Website: 'bluebird.example',
  Address: '12 Main St',
  'Line 2': 'Suite 4',
  City: 'Portland',
  State: 'OR',
  Zip: '97201',
}

/** The fields that stay folded away until they are needed. */
const DETAILS: Record<string, string> = { Fax: '555-0101', Twitter: '@bluebird', Facebook: 'bluebirdcoffee', LinkedIn: 'bluebird-coffee', 'Account number': 'A-42' }

/** The body the server must get for the stored contact: every field it has. */
const STORED_BODY = {
  name: 'Bluebird Coffee',
  first_name: 'Ana',
  last_name: 'Ruiz',
  email: 'ana@bluebird.example',
  phone: '555-0100',
  fax: '555-0101',
  website: 'bluebird.example',
  address: '12 Main St',
  address2: 'Suite 4',
  city: 'Portland',
  state: 'OR',
  zip: '97201',
  country: 'Canada',
  account_number: 'A-42',
  twitter: '@bluebird',
  facebook: 'bluebirdcoffee',
  linkedin: 'bluebird-coffee',
  is_client: false,
}

/** A stored contact with every field filled in, which is not a client. */
const STORED = makeContact({ id: 12, ...STORED_BODY })

/** The same contact as a client. */
const STORED_CLIENT = { ...STORED, is_client: true }

/** Draws the form for somebody who does not exist yet: a client, unless the query says otherwise. */
async function renderNew(routes: Record<string, Handler> = {}, query = '') {
  const server = mockServer({ ...meRoute(), ...routes })
  const rendered = renderScreen(<ContactEditorScreen />, { route: `/settings/clients/new${query}`, path: '/settings/clients/:id' })
  await screen.findByLabelText('Company')
  return { server, ...rendered }
}

/** Draws the form for the stored contact once it has loaded. A client has Leo and May. */
async function renderEdit(routes: Record<string, Handler> = {}, stored: Contact = STORED, query = '') {
  const server = mockServer({ ...meRoute(), [ONE]: json(stored), [PEOPLE]: json([LEO, MAY]), ...routes })
  const rendered = renderScreen(<ContactEditorScreen />, { route: `/settings/clients/12${query}`, path: '/settings/clients/:id' })
  await screen.findByLabelText('Company')
  if (stored.is_client) await screen.findByTestId('add-person')
  return { server, ...rendered }
}

/** The row of one person. */
const row = (name: string) => within(screen.getByRole('group', { name }))

/** The switch that makes a contact a client. */
const clientSwitch = () => screen.getByRole('switch', { name: 'This is a client' })

/** An endpoint that answers when the test says so. */
function later() {
  let answer: (reply: Reply) => void = () => {}
  const pending = new Promise<Reply>((resolve) => {
    answer = resolve
  })
  return { answer, reply: () => pending }
}

/** Adds a row and types a person in it. */
async function addPerson(user: UserEvent, first: string, email: string) {
  await user.click(screen.getByTestId('add-person'))
  await user.keyboard(first)
  await user.type(row(first).getByLabelText('Email'), email)
}

describe('the form for somebody new', () => {
  it('starts as an empty client in the United States, with the rare details folded away', async () => {
    const { user } = await renderNew()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('New client')
    for (const heading of ['Who they are', 'How to reach them', 'Client', 'Billing address', 'People who get invoices']) expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument()
    for (const label of Object.keys(TYPED)) expect(screen.getByLabelText(label)).toHaveValue('')
    expect(screen.getByLabelText('Line 2')).toHaveAttribute('placeholder', 'Suite, floor or attention')
    expect(screen.getByRole('button', { name: /Country/ })).toHaveTextContent('United States')
    expect(screen.getByTestId('contact-save')).toHaveTextContent('Add client')
    expect(screen.queryByTestId('contact-delete')).not.toBeInTheDocument()
    expect(screen.queryByText('Anything else')).not.toBeInTheDocument()

    const more = screen.getByRole('button', { name: 'More details' })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByLabelText('Fax')).not.toBeInTheDocument()
    await user.click(more)
    for (const label of Object.keys(DETAILS)) expect(screen.getByLabelText(label)).toHaveValue('')
  })

  it('starts as a plain contact when the address says so, and the switch turns it into a client', async () => {
    const { user } = await renderNew({}, '?kind=contact&tab=everyone')
    expect(clientSwitch()).not.toBeChecked()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('New contact')
    expect(screen.getByRole('heading', { name: 'Where they are' })).toBeInTheDocument()
    expect(screen.queryByText('Printed on their invoices.')).not.toBeInTheDocument()
    expect(screen.queryByText('People who get invoices')).not.toBeInTheDocument()
    expect(screen.getByTestId('contact-save')).toHaveTextContent('Add contact')
    expect(screen.getByTestId('back')).toHaveAttribute('href', '/settings/clients?tab=everyone')

    await user.click(clientSwitch())
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('New client')
    expect(screen.getByRole('heading', { name: 'Billing address' })).toBeInTheDocument()
    expect(screen.getByText('Printed on their invoices.')).toBeInTheDocument()
    expect(screen.getByText('People who get invoices')).toBeInTheDocument()
    expect(screen.getByTestId('contact-save')).toHaveTextContent('Add client')
  })

  it('sends every field of a contact, then returns to the list of everyone and names who was added', async () => {
    const { server, user, location } = await renderNew({ [CREATE]: json({ ...STORED, country: 'United States' }) }, '?kind=contact')
    await user.click(screen.getByRole('button', { name: 'More details' }))
    for (const [label, text] of Object.entries({ ...TYPED, ...DETAILS })) await user.type(screen.getByLabelText(label), ` ${text} `)
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(location()).toBe('/settings/clients?tab=everyone'))
    expect(server.calls(CREATE)[0].body).toEqual({ ...STORED_BODY, country: 'United States' })
    expect(screen.getByTestId('toast')).toHaveTextContent('Bluebird Coffee has been added.')
  })

  it('adds a client with an address and two people who get invoices in one save, and opens its page', async () => {
    const { server, user, location, router } = await renderNew({ [CREATE]: json(ACME), [ADD_PERSON]: addsPeople() })
    await user.type(screen.getByLabelText('Company'), 'Acme Studio')
    await user.type(screen.getByLabelText('Address'), '22 Mill Road')
    await user.type(screen.getByLabelText('Line 2'), 'Suite 4')
    await addPerson(user, 'Leo', 'leo@example.com')
    await addPerson(user, 'May', 'may@example.com')
    await user.click(screen.getByTestId('add-person'))
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(location()).toBe('/clients/12'))
    expect(router.state.historyAction).toBe('REPLACE')
    expect(server.calls(CREATE)).toHaveLength(1)
    expect(server.calls(CREATE)[0].body).toMatchObject({ name: 'Acme Studio', address: '22 Mill Road', address2: 'Suite 4', is_client: true })
    const sent = server.calls(ADD_PERSON).map((request) => request.body as Record<string, unknown>)
    expect(sent).toHaveLength(2)
    expect(sent[0]).toMatchObject({ first_name: 'Leo', email: 'leo@example.com', invoice_to: true, client_uuid: expect.stringMatching(/^[0-9a-f-]{36}$/) })
    expect(sent[1]).toMatchObject({ first_name: 'May', email: 'may@example.com' })
    expect(sent[1].client_uuid).not.toBe(sent[0].client_uuid)
    expect(screen.getByTestId('toast')).toHaveTextContent('Acme Studio has been added.')
    expect(screen.queryByTestId('dialog-title')).not.toBeInTheDocument()
  })

  it('sends no people who were typed before the switch was turned off', async () => {
    const { server, user, location } = await renderNew({ [CREATE]: json(STORED) })
    await user.type(screen.getByLabelText('Company'), 'Bluebird Coffee')
    await addPerson(user, 'Leo', 'not an email')
    await user.click(clientSwitch())
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(location()).toBe('/settings/clients?tab=everyone'))
    expect(server.calls(CREATE)[0].body).toMatchObject({ is_client: false })
    expect(server.calls(ADD_PERSON)).toHaveLength(0)
  })

  it('takes a first and a last name in place of a company', async () => {
    const { server, user, location } = await renderNew({ [CREATE]: json(makeContact({ id: 13, name: '', first_name: 'Mike', last_name: 'Rosner' })) }, '?kind=contact')
    await user.type(screen.getByLabelText('First name'), 'Mike')
    await user.type(screen.getByLabelText('Last name'), 'Rosner{Enter}')
    await waitFor(() => expect(location()).toBe('/settings/clients?tab=everyone'))
    expect(server.calls(CREATE)[0].body).toMatchObject({ name: '', first_name: 'Mike', last_name: 'Rosner', email: '', fax: '', country: 'United States' })
    expect(screen.getByTestId('toast')).toHaveTextContent('Mike Rosner has been added.')
  })

  it('asks for a company or both names before it asks the server, and puts the cursor there', async () => {
    const { server, user } = await renderNew()
    await user.type(screen.getByLabelText('First name'), 'Mike')
    await user.type(screen.getByLabelText('Email'), 'mike@example.com')
    await user.click(screen.getByTestId('contact-save'))
    expect(screen.getByText(NAME_REQUIRED)).toBeInTheDocument()
    expect(screen.getByLabelText('Company')).toHaveFocus()
    expect(server.calls(CREATE)).toHaveLength(0)

    await user.type(screen.getByLabelText('Last name'), 'R')
    expect(screen.queryByText(NAME_REQUIRED)).not.toBeInTheDocument()
  })

  it('offers every country and a way to have none', async () => {
    const { server, user, location } = await renderNew({ [CREATE]: json(makeContact()) }, '?kind=contact')
    await user.type(screen.getByLabelText('Company'), 'Bluebird Coffee')
    await user.click(screen.getByRole('button', { name: /Country/ }))
    const picker = screen.getByTestId('picker')
    expect(within(picker).getAllByRole('radio')).toHaveLength(245)
    expect(within(picker).getByRole('radio', { name: /^United States$/ })).toHaveAttribute('aria-checked', 'true')
    await user.type(within(picker).getByRole('searchbox'), 'zimb')
    await user.click(within(picker).getByRole('radio', { name: /Zimbabwe/ }))
    expect(screen.getByRole('button', { name: /Country/ })).toHaveTextContent('Zimbabwe')

    await user.click(screen.getByRole('button', { name: /Country/ }))
    await user.click(within(screen.getByTestId('picker')).getByRole('radio', { name: /No country/ }))
    expect(screen.getByRole('button', { name: /Country/ })).toHaveTextContent('Choose a country')

    await user.click(screen.getByRole('button', { name: /Country/ }))
    await user.click(screen.getByTestId('picker-cancel'))
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(location()).toBe('/settings/clients?tab=everyone'))
    expect(server.calls(CREATE)[0].body).toMatchObject({ country: '' })
  })

  it('shows a clash of company names under the company, and of people under the last name', async () => {
    const { server, user } = await renderNew({ [CREATE]: failFields({ name: 'Contact name is already in use.' }) })
    await user.type(screen.getByLabelText('Company'), 'Bluebird Coffee')
    await user.click(screen.getByTestId('contact-save'))
    expect(await screen.findByText('Contact name is already in use.')).toBeInTheDocument()
    expect(screen.queryByTestId('form-error')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('Company')).toHaveFocus())

    await user.clear(screen.getByLabelText('Company'))
    await user.type(screen.getByLabelText('First name'), 'Mike')
    await user.type(screen.getByLabelText('Last name'), 'Rosner')
    server.on({ [CREATE]: failFields({ name: 'Contact first and last name is already in use.' }) })
    await user.click(screen.getByTestId('contact-save'))
    expect(await screen.findByText('Contact first and last name is already in use.')).toBeInTheDocument()
    expect(screen.getByTestId('contact-save')).toBeEnabled()
  })

  it('puts any other refusal under the form', async () => {
    const { user, location } = await renderNew({ [CREATE]: fail('Something broke.', 500) })
    await user.type(screen.getByLabelText('Company'), 'Bluebird Coffee')
    await user.click(screen.getByTestId('contact-save'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('Something broke.')
    expect(location()).toBe('/settings/clients/new')
  })

  it('keeps the form and its new address when a person is refused, and does not add the client again', async () => {
    const add = addsPeople() as Extract<Handler, (...args: never[]) => unknown>
    const taken: Handler = (request) => ((request.body as { email: string }).email === 'leo@example.com' ? failFields({ email: 'Somebody at this client already has this email.' }) : add(request))
    const { server, user, location } = await renderNew({ [CREATE]: json(ACME), [ADD_PERSON]: taken, [PEOPLE]: json([{ ...MAY, id: 9 }]) }, '?search=acme')
    await user.type(screen.getByLabelText('Company'), 'Acme Studio')
    await addPerson(user, 'Leo', 'leo@example.com')
    await addPerson(user, 'May', 'may@example.com')
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(row('Leo').getByLabelText('Email')).toHaveAccessibleDescription('Somebody at this client already has this email.'))
    await waitFor(() => expect(row('Leo').getByLabelText('Email')).toHaveFocus())
    expect(location()).toBe('/settings/clients/12?search=acme')
    expect(screen.queryByTestId('toast')).not.toBeInTheDocument()
    expect(screen.queryByTestId('dialog-title')).not.toBeInTheDocument()
    expect(screen.getByTestId('contact-save')).toHaveTextContent('Save client')
    const first = server.calls(ADD_PERSON)[0].body as { client_uuid: string }

    await user.type(row('Leo').getByLabelText('Email'), '.test')
    expect(row('Leo').queryByRole('alert')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(location()).toBe('/clients/12?search=acme'))
    expect(server.calls(CREATE)).toHaveLength(1)
    expect(server.calls(UPDATE)).toHaveLength(0)
    // Leo and May at first, and Leo once more in case May let go of his email. Then only Leo, with the same id for the row.
    expect(server.calls(ADD_PERSON).map((request) => (request.body as { email: string }).email)).toEqual(['leo@example.com', 'may@example.com', 'leo@example.com', 'leo@example.com.test'])
    expect(server.calls(ADD_PERSON)[3].body).toMatchObject({ client_uuid: first.client_uuid })
  })

  it('sends a corrected email after the answer about the person was lost', async () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView')
    const { server, user, router, location } = await renderNew({ [CREATE]: json(ACME), [ADD_PERSON]: LOST, [PEOPLE]: json([]), [`PUT ${at('/client-people/9')}`]: json(LEO) })
    await user.type(screen.getByLabelText('Company'), 'Acme Studio')
    await addPerson(user, 'Leo', 'leo@wrong.example')
    await user.click(screen.getByTestId('contact-save'))
    const problem = await screen.findByTestId('form-error')
    // The message is at the foot of a long form, so it has to come into view.
    await waitFor(() => expect(scroll.mock.contexts).toEqual([problem]))
    expect(router.state.preventScrollReset).toBe(true)
    expect(screen.queryByTestId('loading')).not.toBeInTheDocument()

    const [first] = server.calls(ADD_PERSON)
    server.on({ [ADD_PERSON]: { status: 200, body: { ...(first.body as object), id: 9, contact_id: 12 } } })
    await user.clear(row('Leo').getByLabelText('Email'))
    await user.type(row('Leo').getByLabelText('Email'), 'leo@example.com')
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(location()).toBe('/clients/12'))
    expect(server.calls(`PUT ${at('/client-people/9')}`)[0].body).toMatchObject({ first_name: 'Leo', email: 'leo@example.com' })
    expect(server.calls(CREATE)).toHaveLength(1)
  })

  it('asks before it is left with something typed, and not when nothing is', async () => {
    const { user, location } = await renderNew()
    await user.type(screen.getByLabelText('Company'), 'A')
    await user.click(screen.getByTestId('back'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Leave without saving?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('What you filled in will be lost.')
    await user.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect(location()).toBe('/settings/clients/new')
    await user.clear(screen.getByLabelText('Company'))
    await user.click(screen.getByTestId('back'))
    expect(location()).toBe('/settings/clients')
  })

  it('asks for a person who is typed in too, but not for an empty row', async () => {
    const { user, location } = await renderNew()
    await user.click(screen.getByTestId('add-person'))
    await user.keyboard('Leo')
    await user.click(screen.getByTestId('back'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Leave without saving?')
    await user.click(screen.getByRole('button', { name: 'Keep editing' }))
    await user.clear(row('Leo').getByLabelText('First name'))
    await user.click(screen.getByTestId('back'))
    expect(location()).toBe('/settings/clients')
  })
})

describe('the form for a stored contact that is not a client', () => {
  it('loads the contact and shows who it is with the ways to reach them', async () => {
    mockServer({ ...meRoute(), [ONE]: json(STORED) })
    renderScreen(<ContactEditorScreen />, { route: '/settings/clients/12', path: '/settings/clients/:id' })
    expect(screen.getByText('Loading the contact…')).toBeInTheDocument()
    expect(await screen.findByLabelText('Company')).toHaveValue('Bluebird Coffee')
    expect(screen.getByLabelText('Last name')).toHaveValue('Ruiz')
    expect(screen.getByLabelText('Line 2')).toHaveValue('Suite 4')
    expect(screen.getByLabelText('Zip')).toHaveValue('97201')
    expect(screen.getByRole('button', { name: /Country/ })).toHaveTextContent('Canada')
    expect(screen.getByRole('link', { name: 'Email' })).toHaveAttribute('href', 'mailto:ana@bluebird.example')
    expect(screen.getByRole('link', { name: 'Call' })).toHaveAttribute('href', 'tel:5550100')
    expect(screen.getByRole('link', { name: 'Website' })).toHaveAttribute('href', 'https://bluebird.example/')
  })

  it('has no people, and never asks for them', async () => {
    const { server } = await renderEdit()
    expect(screen.queryByText('People who get invoices')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Where they are' })).toBeInTheDocument()
    expect(server.calls(PEOPLE)).toHaveLength(0)
  })

  it('opens the rare details by itself when one of them is filled in', async () => {
    const { unmount } = await renderEdit()
    for (const [label, text] of Object.entries(DETAILS)) expect(screen.getByLabelText(label)).toHaveValue(text)
    unmount()
    await renderEdit({}, makeContact({ phone: '555-0100' }))
    expect(screen.getByRole('button', { name: 'More details' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('sends all the other fields unchanged when one is edited', async () => {
    const { server, user, location } = await renderEdit({ [UPDATE]: json({ ...STORED, city: 'Salem' }) }, STORED, '?tab=everyone&search=blue')
    await user.clear(screen.getByLabelText('City'))
    await user.type(screen.getByLabelText('City'), 'Salem')
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(location()).toBe('/settings/clients?tab=everyone&search=blue'))
    expect(server.calls(UPDATE)[0].body).toEqual({ ...STORED_BODY, city: 'Salem' })
    expect(screen.getByTestId('toast')).toHaveTextContent('Saved.')
  })

  it('changes nothing on the server when nothing was touched', async () => {
    const { server, user, location } = await renderEdit()
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(location()).toBe('/settings/clients?tab=everyone'))
    expect(server.requests.filter((request) => request.method !== 'GET')).toEqual([])
    expect(screen.getByTestId('toast')).toHaveTextContent('Saved.')
  })

  it('becomes a client with the switch, and then opens its page', async () => {
    const { server, user, location } = await renderEdit({ [UPDATE]: json(STORED_CLIENT), [PEOPLE]: json([]), [ADD_PERSON]: addsPeople() })
    await user.click(clientSwitch())
    await screen.findByTestId('add-person')
    await addPerson(user, 'Leo', 'leo@example.com')
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(location()).toBe('/clients/12'))
    expect(server.calls(UPDATE)[0].body).toEqual({ ...STORED_BODY, is_client: true })
    expect(server.calls(ADD_PERSON)).toHaveLength(1)
  })

  it('covers the page while it saves, so that nothing is typed that would be lost', async () => {
    const { answer, reply } = later()
    const { user, location } = await renderEdit({ [UPDATE]: reply })
    await user.type(screen.getByLabelText('City'), '!')
    await user.keyboard('{Enter}')
    expect(await screen.findByTestId('loading')).toHaveTextContent('Saving…')
    await user.keyboard('more')
    expect(screen.getByLabelText('City')).toHaveValue('Portland!')
    await act(async () => answer(json(STORED)))
    await waitFor(() => expect(location()).toBe('/settings/clients?tab=everyone'))
    expect(screen.queryByTestId('loading')).not.toBeInTheDocument()
  })

  it('does not pull somebody back who left while it saved', async () => {
    const { answer, reply } = later()
    const { user, router, location } = await renderEdit({ [UPDATE]: reply })
    await user.type(screen.getByLabelText('City'), '!')
    await user.click(screen.getByTestId('contact-save'))
    await act(() => router.navigate('/ledger'))
    await user.click(await screen.findByRole('button', { name: 'Leave' }))
    await waitFor(() => expect(location()).toBe('/ledger'))
    await act(async () => answer(json(STORED)))
    expect(await screen.findByTestId('toast')).toHaveTextContent('Saved.')
    expect(location()).toBe('/ledger')
  })

  it('starts from the newest copy when it is opened again', async () => {
    const { server, router } = await renderEdit()
    await act(() => router.navigate('/ledger'))
    server.on({ [ONE]: json({ ...STORED_CLIENT, address: '9 New Street' }) })
    await act(() => router.navigate('/settings/clients/12'))
    expect(await screen.findByLabelText('Address')).toHaveValue('9 New Street')
    expect(clientSwitch()).toBeChecked()
  })

  it('does not open from an old copy when the newest one does not load', async () => {
    const { server, user, router } = await renderEdit()
    await act(() => router.navigate('/ledger'))
    server.on({ [ONE]: fail('Busy.', 503) })
    await act(() => router.navigate('/settings/clients/12'))
    expect(await screen.findByText('Busy.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Company')).not.toBeInTheDocument()
    server.on({ [ONE]: json(STORED) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByLabelText('Company')).toHaveValue('Bluebird Coffee')
  })

  it('offers a country the list does not have when the contact has it', async () => {
    const { user } = await renderEdit({}, { ...STORED, country: 'Atlantis' })
    await user.click(screen.getByRole('button', { name: /Country/ }))
    const picker = screen.getByTestId('picker')
    expect(within(picker).getAllByRole('radio')).toHaveLength(246)
    expect(within(picker).getByRole('radio', { name: /Atlantis/ })).toHaveAttribute('aria-checked', 'true')
  })

  it('leaves a contact without a country without one, and without links when there is no way to reach them', async () => {
    const { server, user } = await renderEdit({ [UPDATE]: json(makeContact()) }, makeContact())
    expect(screen.getByRole('button', { name: /Country/ })).toHaveTextContent('Choose a country')
    expect(screen.queryByRole('link', { name: 'Email' })).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('City'), 'Salem')
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(server.calls(UPDATE)).toHaveLength(1))
    expect(server.calls(UPDATE)[0].body).toMatchObject({ name: 'Bluebird Coffee', city: 'Salem', country: '' })
  })

  it('refuses to save a stored contact without any name', async () => {
    const { server, user } = await renderEdit()
    await user.clear(screen.getByLabelText('Company'))
    await user.clear(screen.getByLabelText('Last name'))
    await user.click(screen.getByTestId('contact-save'))
    expect(screen.getByText(NAME_REQUIRED)).toBeInTheDocument()
    expect(server.calls(UPDATE)).toHaveLength(0)
  })

  it('deletes only after a yes, then returns to the list without asking again', async () => {
    const { server, user, location } = await renderEdit({ [DELETE]: NO_CONTENT })
    await user.type(screen.getByLabelText('City'), '!')
    await user.click(screen.getByTestId('contact-delete'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Delete Bluebird Coffee?')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(server.calls(DELETE)).toHaveLength(0)

    await user.click(screen.getByTestId('contact-delete'))
    await user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(location()).toBe('/settings/clients?tab=everyone'))
    expect(server.calls(DELETE)).toHaveLength(1)
    expect(server.calls(ONE)).toHaveLength(1)
    expect(screen.getByTestId('toast')).toHaveTextContent('Bluebird Coffee has been deleted.')
    expect(screen.queryByTestId('dialog-title')).not.toBeInTheDocument()
  })

  it('gives the server’s reason when the contact is in use, and stays', async () => {
    const { user, location } = await renderEdit({ [DELETE]: fail('Can not delete contact. It is in use by one or more ledger entries.') })
    await user.click(screen.getByTestId('contact-delete'))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByText('Bluebird Coffee is in use')).toBeInTheDocument()
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Can not delete contact. It is in use by one or more ledger entries. Move its entries to another contact first.')
    expect(location()).toBe('/settings/clients/12')
  })

  it('stops showing a contact the server no longer has', async () => {
    const { server, client } = await renderEdit()
    server.on({ [ONE]: fail('Contact not found.', 404) })
    await act(() => client.invalidateQueries())
    expect(await screen.findByText('Contact not found.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Company')).not.toBeInTheDocument()
  })

  it('keeps the form when a reload fails for another reason', async () => {
    const { server, client } = await renderEdit()
    server.on({ [ONE]: fail('Busy.', 503) })
    await act(() => client.invalidateQueries())
    await waitFor(() => expect(server.calls(ONE)).toHaveLength(2))
    expect(screen.getByLabelText('Company')).toHaveValue('Bluebird Coffee')
  })

  it('offers a retry when the contact does not load', async () => {
    const server = mockServer({ ...meRoute(), [ONE]: fail('Contact not found.', 404) })
    const { user } = renderScreen(<ContactEditorScreen />, { route: '/settings/clients/12', path: '/settings/clients/:id' })
    expect(await screen.findByText('Contact not found.')).toBeInTheDocument()
    server.on({ [ONE]: json(STORED) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByLabelText('Company')).toHaveValue('Bluebird Coffee')
  })

  it('asks the server nothing for an address that names no contact', async () => {
    const server = mockServer(meRoute())
    renderScreen(<ContactEditorScreen />, { route: '/settings/clients/abc', path: '/settings/clients/:id' })
    expect(await screen.findByText('Contact not found.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(server.requests.map((request) => request.path)).toEqual(['/oauth/me'])
  })
})

describe('the form for a stored client', () => {
  it('has its people and no Delete, and goes back to its page', async () => {
    await renderEdit({}, STORED_CLIENT, '?search=blue')
    expect(row('Leo Park').getByLabelText('Email')).toHaveValue('leo@example.com')
    expect(row('May Lin').getByRole('switch', { name: 'Gets invoices' })).not.toBeChecked()
    expect(screen.queryByTestId('contact-delete')).not.toBeInTheDocument()
    expect(screen.getByTestId('back')).toHaveAttribute('href', '/clients/12?search=blue')
    expect(screen.getByTestId('contact-save')).toHaveTextContent('Save client')
  })

  it('sends only the people that changed, with their phone number, and not the contact', async () => {
    const { server, user, location } = await renderEdit({ [`PUT ${at('/client-people/7')}`]: json(LEO) }, STORED_CLIENT)
    await user.clear(row('Leo Park').getByLabelText('Title'))
    await user.type(row('Leo Park').getByLabelText('Title'), 'Owner')
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(location()).toBe('/clients/12'))
    const sent = server.requests.filter((request) => request.method !== 'GET')
    expect(sent.map((request) => `${request.method} ${request.path}`)).toEqual([`PUT ${at('/client-people/7')}`])
    expect(sent[0].body).toEqual({ first_name: 'Leo', last_name: 'Park', email: 'leo@example.com', title: 'Owner', phone: '555-0100', invoice_to: true })
  })

  it('removes a person only when the form is saved', async () => {
    const { server, user, location } = await renderEdit({ [`DELETE ${at('/client-people/8')}`]: NO_CONTENT }, STORED_CLIENT)
    await user.click(screen.getByRole('button', { name: 'Remove May Lin' }))
    expect(server.requests.filter((request) => request.method === 'DELETE')).toHaveLength(0)
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(location()).toBe('/clients/12'))
    expect(server.requests.filter((request) => request.method === 'DELETE')).toHaveLength(1)
  })

  it('checks the people before it asks the server', async () => {
    const { server, user } = await renderEdit({}, STORED_CLIENT)
    await user.click(row('May Lin').getByRole('switch', { name: 'Gets invoices' }))
    await user.click(screen.getByTestId('add-person'))
    await user.keyboard('Kim')
    await user.type(row('Kim').getByLabelText('Email'), 'LEO@example.com')
    await user.click(screen.getByTestId('contact-save'))
    expect(row('May Lin').getByLabelText('Email')).toHaveAccessibleDescription('Add an email to send invoices to this person.')
    expect(row('Kim').getByLabelText('Email')).toHaveAccessibleDescription('Somebody at this client already has this email.')
    expect(row('May Lin').getByLabelText('Email')).toHaveFocus()
    expect(server.requests.filter((request) => request.method !== 'GET')).toEqual([])

    // Typing in one row leaves the message of the other.
    await user.keyboard('may@example.com')
    expect(row('May Lin').queryByRole('alert')).not.toBeInTheDocument()
    expect(row('Kim').getByRole('alert')).toBeInTheDocument()
  })

  it('turns the switch back on when the server refuses, and says why under it', async () => {
    const refusal: Reply = { status: 409, body: { error: 'This client has projects or invoices, so it stays a client.', code: 'in_use', details: { projects: 2 } } }
    const { server, user, location } = await renderEdit({ [UPDATE]: refusal }, STORED_CLIENT)
    await user.click(clientSwitch())
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(clientSwitch()).toBeChecked())
    expect(clientSwitch()).toHaveAccessibleDescription(/This client has projects or invoices, so it stays a client\.$/)
    await waitFor(() => expect(clientSwitch()).toHaveFocus())
    expect(screen.queryByTestId('form-error')).not.toBeInTheDocument()
    expect(row('Leo Park').getByLabelText('Email')).toHaveValue('leo@example.com')
    expect(location()).toBe('/settings/clients/12')
    expect(server.calls(UPDATE)[0].body).toMatchObject({ is_client: false })
  })

  it('sends nothing about people with the switch off, whatever was done to them before', async () => {
    const { server, user, location } = await renderEdit({ [UPDATE]: json(STORED) }, STORED_CLIENT)
    await user.click(screen.getByRole('button', { name: 'Remove May Lin' }))
    await addPerson(user, 'Kim', 'kim@example.com')
    await user.click(clientSwitch())
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(location()).toBe('/settings/clients?tab=everyone'))
    expect(server.requests.filter((request) => request.method !== 'GET').map((request) => `${request.method} ${request.path}`)).toEqual([`PUT ${at('/contacts/12')}`])
  })

  it('shows a refusal that is about no row under the form, and keeps what was saved', async () => {
    const { server, user } = await renderEdit({ [UPDATE]: json(STORED_CLIENT), [ADD_PERSON]: { status: 422, body: { error: 'A client can have 50 people at most.', code: 'too_many_people' } } }, STORED_CLIENT)
    await user.type(screen.getByLabelText('City'), '!')
    await addPerson(user, 'Kim', 'kim@example.com')
    await user.click(screen.getByTestId('contact-save'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('A client can have 50 people at most.')
    await waitFor(() => expect(screen.queryByTestId('loading')).not.toBeInTheDocument())
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(server.calls(ADD_PERSON)).toHaveLength(2))
    expect(server.calls(UPDATE)).toHaveLength(1)
  })

  it('keeps what is typed when the people load again', async () => {
    const { server, user, client } = await renderEdit({}, STORED_CLIENT)
    await user.type(row('Leo Park').getByLabelText('Title'), '!')
    await act(() => client.invalidateQueries())
    await waitFor(() => expect(server.calls(PEOPLE)).toHaveLength(2))
    expect(row('Leo Park').getByLabelText('Title')).toHaveValue('Accounts!')
  })

  it('can save the contact when its people did not load, and leaves them alone', async () => {
    const server = mockServer({ ...meRoute(), [ONE]: json(STORED_CLIENT), [PEOPLE]: fail('Busy.', 500), [UPDATE]: json(STORED_CLIENT) })
    const { user, location } = renderScreen(<ContactEditorScreen />, { route: '/settings/clients/12', path: '/settings/clients/:id' })
    expect(await screen.findByText('These did not load.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('City'), '!')
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(location()).toBe('/clients/12'))
    expect(server.requests.filter((request) => request.method !== 'GET').map((request) => request.method)).toEqual(['PUT'])
  })

  it('asks before it is left with a person changed', async () => {
    const { user, location } = await renderEdit({}, STORED_CLIENT)
    await user.click(row('Leo Park').getByRole('switch', { name: 'Gets invoices' }))
    await user.click(screen.getByTestId('back'))
    await user.click(screen.getByRole('button', { name: 'Leave' }))
    await waitFor(() => expect(location()).toBe('/clients/12'))
  })
})

describe('the form for a member', () => {
  it.each(['new', '12'])('is closed at %s, and asks for nothing', async (id) => {
    const server = mockServer({ ...meRoute(ME_MEMBER), [`GET ${at('/members')}`]: json(SAM_OWNS) })
    renderScreen(<ContactEditorScreen />, { route: `/settings/clients/${id}`, path: '/settings/clients/:id' })
    expect(await screen.findByText('For the owner and admins')).toBeInTheDocument()
    expect(screen.queryByLabelText('Company')).not.toBeInTheDocument()
    expect(server.requests.some((request) => request.path.includes('/contacts'))).toBe(false)
  })
})
