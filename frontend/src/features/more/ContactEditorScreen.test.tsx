//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { fail, failFields, json, mockServer, NO_CONTENT, type Handler } from '../../test/server'
import { NAME_REQUIRED } from './contactForm'
import { ContactEditorScreen } from './ContactEditorScreen'
import { at, makeContact } from './testData'

const CREATE = `POST ${at('/contacts')}`
const ONE = `GET ${at('/contacts/12')}`
const UPDATE = `PUT ${at('/contacts/12')}`
const DELETE = `DELETE ${at('/contacts/12')}`

/** What is typed into each field of the form, by its label. */
const TYPED: Record<string, string> = {
  Company: 'Bluebird Coffee',
  'First name': 'Ana',
  'Last name': 'Ruiz',
  Email: 'ana@bluebird.example',
  Phone: '555-0100',
  Fax: '555-0101',
  Website: 'bluebird.example',
  Address: '12 Main St',
  City: 'Portland',
  State: 'OR',
  Zip: '97201',
  Twitter: '@bluebird',
  Facebook: 'bluebirdcoffee',
  LinkedIn: 'bluebird-coffee',
  'Account number': 'A-42',
}

/** A stored contact with every field filled in. */
const STORED = makeContact({
  id: 12,
  name: 'Bluebird Coffee',
  first_name: 'Ana',
  last_name: 'Ruiz',
  email: 'ana@bluebird.example',
  phone: '555-0100',
  fax: '555-0101',
  website: 'bluebird.example',
  address: '12 Main St',
  city: 'Portland',
  state: 'OR',
  zip: '97201',
  country: 'Canada',
  account_number: 'A-42',
  twitter: '@bluebird',
  facebook: 'bluebirdcoffee',
  linkedin: 'bluebird-coffee',
})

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
  city: 'Portland',
  state: 'OR',
  zip: '97201',
  country: 'Canada',
  account_number: 'A-42',
  twitter: '@bluebird',
  facebook: 'bluebirdcoffee',
  linkedin: 'bluebird-coffee',
}

/** Draws the form for a contact that does not exist yet. */
function renderNew(routes: Record<string, Handler> = {}) {
  const server = mockServer(routes)
  return { server, ...renderScreen(<ContactEditorScreen />, { route: '/settings/contacts/new' }) }
}

/** Draws the form for the stored contact once it has loaded. */
async function renderEdit(routes: Record<string, Handler> = {}, stored = STORED) {
  const server = mockServer({ [ONE]: json(stored), ...routes })
  const rendered = renderScreen(<ContactEditorScreen />, { route: '/settings/contacts/12', path: '/settings/contacts/:id' })
  await screen.findByLabelText('Company')
  return { server, ...rendered }
}

describe('ContactEditorScreen for a new contact', () => {
  it('starts empty, in the United States, under the four headings', () => {
    renderNew()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('New contact')
    for (const heading of ['Who they are', 'How to reach them', 'Where they are', 'Anything else']) expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument()
    for (const label of Object.keys(TYPED)) expect(screen.getByLabelText(label)).toHaveValue('')
    expect(screen.getByRole('button', { name: /Country/ })).toHaveTextContent('United States')
    expect(screen.queryByTestId('contact-delete')).not.toBeInTheDocument()
  })

  it('sends every field, then returns to the list and names who was added', async () => {
    const { server, user, location } = renderNew({ [CREATE]: json({ ...STORED, country: 'United States' }) })
    for (const [label, text] of Object.entries(TYPED)) await user.type(screen.getByLabelText(label), ` ${text} `)
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(location()).toBe('/settings/contacts'))
    expect(server.calls(CREATE)[0].body).toEqual({ ...STORED_BODY, country: 'United States' })
    expect(screen.getByTestId('toast')).toHaveTextContent('Bluebird Coffee has been added.')
  })

  it('takes a first and a last name in place of a company', async () => {
    const { server, user, location } = renderNew({ [CREATE]: json(makeContact({ id: 13, name: '', first_name: 'Mike', last_name: 'Rosner' })) })
    await user.type(screen.getByLabelText('First name'), 'Mike')
    await user.type(screen.getByLabelText('Last name'), 'Rosner{Enter}')
    await waitFor(() => expect(location()).toBe('/settings/contacts'))
    expect(server.calls(CREATE)[0].body).toMatchObject({ name: '', first_name: 'Mike', last_name: 'Rosner', email: '', fax: '', country: 'United States' })
    expect(screen.getByTestId('toast')).toHaveTextContent('Mike Rosner has been added.')
  })

  it('asks for a company or both names before it asks the server', async () => {
    const { server, user } = renderNew()
    await user.type(screen.getByLabelText('First name'), 'Mike')
    await user.type(screen.getByLabelText('Email'), 'mike@example.com')
    await user.click(screen.getByTestId('contact-save'))
    expect(screen.getByText(NAME_REQUIRED)).toBeInTheDocument()
    expect(server.requests).toHaveLength(0)

    await user.type(screen.getByLabelText('Last name'), 'R')
    expect(screen.queryByText(NAME_REQUIRED)).not.toBeInTheDocument()
  })

  it('offers every country and a way to have none', async () => {
    const { server, user, location } = renderNew({ [CREATE]: json(makeContact()) })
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
    await waitFor(() => expect(location()).toBe('/settings/contacts'))
    expect(server.calls(CREATE)[0].body).toMatchObject({ country: '' })
  })

  it('shows a clash of company names under the company, and of people under the last name', async () => {
    const { server, user } = renderNew({ [CREATE]: failFields({ name: 'Contact name is already in use.' }) })
    await user.type(screen.getByLabelText('Company'), 'Bluebird Coffee')
    await user.click(screen.getByTestId('contact-save'))
    expect(await screen.findByText('Contact name is already in use.')).toBeInTheDocument()
    expect(screen.queryByTestId('form-error')).not.toBeInTheDocument()

    await user.clear(screen.getByLabelText('Company'))
    await user.type(screen.getByLabelText('First name'), 'Mike')
    await user.type(screen.getByLabelText('Last name'), 'Rosner')
    server.on({ [CREATE]: failFields({ name: 'Contact first and last name is already in use.' }) })
    await user.click(screen.getByTestId('contact-save'))
    expect(await screen.findByText('Contact first and last name is already in use.')).toBeInTheDocument()
    expect(screen.getByTestId('contact-save')).toBeEnabled()
  })

  it('puts any other refusal under the form', async () => {
    const { user, location } = renderNew({ [CREATE]: fail('Something broke.', 500) })
    await user.type(screen.getByLabelText('Company'), 'Bluebird Coffee')
    await user.click(screen.getByTestId('contact-save'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('Something broke.')
    expect(location()).toBe('/settings/contacts/new')
  })

  it('offers the details once on a phone', async () => {
    const { user } = renderNew()
    await user.click(screen.getByTestId('more-details'))
    expect(screen.queryByTestId('more-details')).not.toBeInTheDocument()
  })
})

describe('ContactEditorScreen for a stored contact', () => {
  it('loads the contact and shows who it is with the ways to reach them', async () => {
    mockServer({ [ONE]: json(STORED) })
    renderScreen(<ContactEditorScreen />, { route: '/settings/contacts/12', path: '/settings/contacts/:id' })
    expect(screen.getByText('Loading the contact…')).toBeInTheDocument()
    expect(await screen.findByLabelText('Company')).toHaveValue('Bluebird Coffee')
    expect(screen.getByLabelText('Last name')).toHaveValue('Ruiz')
    expect(screen.getByLabelText('Zip')).toHaveValue('97201')
    expect(screen.getByRole('button', { name: /Country/ })).toHaveTextContent('Canada')
    expect(screen.getByRole('link', { name: 'Email' })).toHaveAttribute('href', 'mailto:ana@bluebird.example')
    expect(screen.getByRole('link', { name: 'Call' })).toHaveAttribute('href', 'tel:5550100')
    expect(screen.getByRole('link', { name: 'Website' })).toHaveAttribute('href', 'https://bluebird.example/')
    expect(screen.queryByTestId('more-details')).not.toBeInTheDocument()
  })

  it('shows the fax and the account number without a way to change them', async () => {
    await renderEdit()
    expect(screen.queryByLabelText('Fax')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Account number')).not.toBeInTheDocument()
    expect(screen.getByText('555-0101')).toBeInTheDocument()
    expect(screen.getByText('A-42')).toBeInTheDocument()
    expect(screen.getByText('Account number and fax are set when a contact is added and stay as they are.')).toBeInTheDocument()
  })

  it('saves the whole contact, changed or not', async () => {
    const { server, user, location } = await renderEdit({ [UPDATE]: json({ ...STORED, city: 'Salem' }) })
    await user.clear(screen.getByLabelText('City'))
    await user.type(screen.getByLabelText('City'), 'Salem')
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(location()).toBe('/settings/contacts'))
    expect(server.calls(UPDATE)[0].body).toEqual({ ...STORED_BODY, city: 'Salem' })
    expect(screen.getByTestId('toast')).toHaveTextContent('The contact has been saved.')
  })

  it('keeps an empty country empty and a country the list does not have', async () => {
    const { user } = await renderEdit({}, { ...STORED, country: 'Atlantis' })
    await user.click(screen.getByRole('button', { name: /Country/ }))
    const picker = screen.getByTestId('picker')
    expect(within(picker).getAllByRole('radio')).toHaveLength(246)
    expect(within(picker).getByRole('radio', { name: /Atlantis/ })).toHaveAttribute('aria-checked', 'true')
  })

  it('leaves a contact without a country without one, and without links when there is no way to reach them', async () => {
    const { server, user, location } = await renderEdit({ [UPDATE]: json(makeContact()) }, makeContact())
    expect(screen.getByRole('button', { name: /Country/ })).toHaveTextContent('Choose a country')
    expect(screen.queryByRole('link', { name: 'Email' })).not.toBeInTheDocument()
    expect(screen.getByTestId('more-details')).toBeInTheDocument()
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(location()).toBe('/settings/contacts'))
    expect(server.calls(UPDATE)[0].body).toMatchObject({ name: 'Bluebird Coffee', country: '' })
  })

  it('refuses to save a stored contact without any name', async () => {
    const { server, user } = await renderEdit()
    await user.clear(screen.getByLabelText('Company'))
    await user.clear(screen.getByLabelText('Last name'))
    await user.click(screen.getByTestId('contact-save'))
    expect(screen.getByText(NAME_REQUIRED)).toBeInTheDocument()
    expect(server.calls(UPDATE)).toHaveLength(0)
  })

  it('deletes only after a yes, then returns to the list', async () => {
    const { server, user, location } = await renderEdit({ [DELETE]: NO_CONTENT })
    await user.click(screen.getByTestId('contact-delete'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Delete Bluebird Coffee?')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(server.calls(DELETE)).toHaveLength(0)

    await user.click(screen.getByTestId('contact-delete'))
    await user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(location()).toBe('/settings/contacts'))
    expect(server.calls(DELETE)).toHaveLength(1)
    expect(server.calls(ONE)).toHaveLength(1)
    expect(screen.getByTestId('toast')).toHaveTextContent('Bluebird Coffee has been deleted.')
  })

  it('stops showing a contact the server no longer has', async () => {
    const { server, client } = await renderEdit()
    server.on({ [ONE]: fail('Contact not found.', 404) })
    await client.invalidateQueries()
    expect(await screen.findByText('Contact not found.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Company')).not.toBeInTheDocument()
  })

  it('keeps the form when a reload fails for another reason', async () => {
    const { server, client } = await renderEdit()
    server.on({ [ONE]: fail('Busy.', 503) })
    await client.invalidateQueries()
    await waitFor(() => expect(server.calls(ONE)).toHaveLength(2))
    expect(screen.getByLabelText('Company')).toHaveValue('Bluebird Coffee')
  })

  it('gives the server’s reason when the contact is in use, and stays', async () => {
    const { user, location } = await renderEdit({ [DELETE]: fail('Can not delete contact. It is in use by one or more ledger entries.') })
    await user.click(screen.getByTestId('contact-delete'))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByText('Bluebird Coffee is in use')).toBeInTheDocument()
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Can not delete contact. It is in use by one or more ledger entries. Move its entries to another contact first.')
    expect(location()).toBe('/settings/contacts/12')
  })

  it('gives any other reason as it is', async () => {
    const { user } = await renderEdit({ [DELETE]: fail('Something broke.', 500) })
    await user.click(screen.getByTestId('contact-delete'))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByText('Oops!')).toBeInTheDocument()
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Something broke.')
    expect(screen.getByTestId('dialog-message')).not.toHaveTextContent('Move its entries')
  })

  it('offers a retry when the contact does not load', async () => {
    const server = mockServer({ [ONE]: fail('Contact not found.', 404) })
    const { user } = renderScreen(<ContactEditorScreen />, { route: '/settings/contacts/12', path: '/settings/contacts/:id' })
    expect(await screen.findByText('Contact not found.')).toBeInTheDocument()
    server.on({ [ONE]: json(STORED) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByLabelText('Company')).toHaveValue('Bluebird Coffee')
  })

  it('asks the server nothing for an address that names no contact', () => {
    const server = mockServer()
    renderScreen(<ContactEditorScreen />, { route: '/settings/contacts/abc', path: '/settings/contacts/:id' })
    expect(screen.getByText('Contact not found.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(server.requests).toHaveLength(0)
  })
})
