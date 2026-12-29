//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { fail, mockServer, page, type Handler } from '../../test/server'
import { ContactsScreen, SEARCH_PAUSE_MS } from './ContactsScreen'
import { at, makeContact } from './testData'

const LIST = `GET ${at('/contacts')}`
const BLUEBIRD = makeContact({ id: 12, name: 'Bluebird Coffee', first_name: 'Ana', last_name: 'Ruiz', email: 'ana@bluebird.example' })
const MIKE = makeContact({ id: 13, name: '', first_name: 'Mike', last_name: 'Rosner', phone: '555-0100' })

/** Draws the contacts screen at an address. */
function renderContacts(handler: Handler, route = '/settings/contacts') {
  const server = mockServer({ [LIST]: handler })
  return { server, ...renderScreen(<ContactsScreen />, { route }) }
}

describe('ContactsScreen', () => {
  it('lists the contacts with a line about each and a link to its editor', async () => {
    const { server } = renderContacts(page([BLUEBIRD, MIKE]))
    expect(screen.getByText('Loading your contacts…')).toBeInTheDocument()
    const first = await screen.findByTestId('contact-12')
    expect(first).toHaveAttribute('href', '/settings/contacts/12')
    expect(first).toHaveTextContent('Bluebird Coffee')
    expect(first).toHaveTextContent('Ana Ruiz')
    expect(first).toHaveTextContent('ana@bluebird.example')
    const second = screen.getByTestId('contact-13')
    expect(second).toHaveTextContent('Mike Rosner')
    expect(second).toHaveTextContent('555-0100')
    expect(screen.getByText('2 contacts')).toBeInTheDocument()
    expect(screen.getByTestId('new-contact')).toHaveAttribute('href', '/settings/contacts/new')
    expect(server.calls(LIST)[0].query).toMatchObject({ page: '1', limit: '50' })
    expect(server.calls(LIST)[0].query.search).toBeUndefined()
    expect(screen.queryByTestId('load-more')).not.toBeInTheDocument()
  })

  it('names a contact without any name', async () => {
    renderContacts(page([makeContact({ id: 14, name: '' })]))
    expect(await screen.findByTestId('contact-14')).toHaveTextContent('No name')
  })

  it('says so when there are no contacts, and offers no search', async () => {
    renderContacts(page([]))
    expect(await screen.findByText('No contacts yet')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Search contacts')).not.toBeInTheDocument()
    expect(screen.getByTestId('new-contact')).toBeInTheDocument()
  })

  it('starts from the search in the address and says when nobody matches', async () => {
    const { server } = renderContacts(page([]), '/settings/contacts?search=zzz')
    expect(await screen.findByText('Nobody by that name')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Search contacts')).toHaveValue('zzz')
    expect(server.calls(LIST)[0].query.search).toBe('zzz')
  })

  it('asks the server once typing pauses, and keeps the search in the address', async () => {
    const { server, user, location } = renderContacts((request) => (request.query.search ? page([BLUEBIRD], { total: 1 }) : page([BLUEBIRD, MIKE])))
    await screen.findByTestId('contact-13')
    await user.type(screen.getByPlaceholderText('Search contacts'), 'blue')
    expect(location()).toBe('/settings/contacts')
    await waitFor(() => expect(location()).toBe('/settings/contacts?search=blue'), { timeout: SEARCH_PAUSE_MS * 5 })
    await waitFor(() => expect(screen.queryByTestId('contact-13')).not.toBeInTheDocument())
    expect(screen.getByText('1 found')).toBeInTheDocument()
    const searches = server.calls(LIST).filter((request) => request.query.search)
    expect(searches).toHaveLength(1)
    expect(searches[0].query).toMatchObject({ search: 'blue', page: '1' })
  })

  it('searches at once on Enter, and drops the search when the field is cleared', async () => {
    const { user, location } = renderContacts(page([BLUEBIRD, MIKE]))
    await screen.findByTestId('contact-12')
    await user.type(screen.getByPlaceholderText('Search contacts'), ' ros {Enter}')
    expect(location()).toBe('/settings/contacts?search=ros')
    await user.clear(screen.getByPlaceholderText('Search contacts'))
    await user.keyboard('{Enter}')
    expect(location()).toBe('/settings/contacts')
  })

  it('loads the next page on request and adds it to the list', async () => {
    const { server, user } = renderContacts((request) => (request.query.page === '2' ? page([MIKE], { total: 2 }) : page([BLUEBIRD], { lastPage: false, total: 2 })))
    await screen.findByTestId('contact-12')
    expect(screen.queryByTestId('contact-13')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('load-more'))
    expect(await screen.findByTestId('contact-13')).toBeInTheDocument()
    expect(screen.getByTestId('contact-12')).toBeInTheDocument()
    expect(server.calls(LIST)[1].query).toMatchObject({ page: '2' })
    await waitFor(() => expect(screen.queryByTestId('load-more')).not.toBeInTheDocument())
  })

  it('offers a retry when the list does not load', async () => {
    const { server, user } = renderContacts(fail('The contacts are away.', 500))
    expect(await screen.findByText('The contacts are away.')).toBeInTheDocument()
    server.on({ [LIST]: page([BLUEBIRD]) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('contact-12')).toBeInTheDocument()
  })
})
