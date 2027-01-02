//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { DataTable } from '../../design/table'
import type { Contact } from '../../api/types'
import { renderScreen } from '../../test/render'
import { fail, json, mockServer, page, type Handler, type Reply } from '../../test/server'
import { ACME } from '../clients/testData'
import { ContactsScreen, SEARCH_PAUSE_MS, useClientColumns } from './ContactsScreen'
import { at, makeContact, ME_MEMBER, meRoute, SAM_OWNS } from './testData'

const LIST = `GET ${at('/contacts')}`
const HARBOR = makeContact({ id: 15, name: 'Harbor Print Co', is_client: true, active_project_count: 0, outstanding_cents: 120000, late_cents: 120000 })
const MIKE = makeContact({ id: 13, name: '', first_name: 'Mike', last_name: 'Rosner', phone: '555-0100' })
const OLD = { ...ACME, id: 16, name: 'Old Mill', archived_at: '2026-12-03T12:00:00Z' }

/** Draws the list at an address. */
function renderContacts(handler: Handler, route = '/settings/clients') {
  const server = mockServer({ ...meRoute(), [LIST]: handler })
  return { server, ...renderScreen(<ContactsScreen />, { route }) }
}

/** Answers each tab with its own contacts. */
const byKind: Handler = ({ query }) => page(query.kind === 'clients' ? [ACME, HARBOR] : query.kind === 'archived' ? [OLD] : [ACME, MIKE])

describe('ContactsScreen', () => {
  it('opens at the clients, with their person and their active projects', async () => {
    const { server, user, location } = renderContacts(byKind)
    expect(screen.getByText('Loading your clients…')).toBeInTheDocument()
    const table = await screen.findByRole('table', { name: 'Clients' })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Clients & contacts')
    expect(screen.getByRole('tab', { name: 'Clients' })).toHaveAttribute('aria-selected', 'true')
    const [head, acme, harbor] = within(table).getAllByRole('row')
    expect(within(head).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Client', 'Active projects', 'Unbilled', 'Open'])
    expect(acme).toHaveTextContent('Ana Ruiz · ana@example.com')
    expect(within(acme).getByText('3')).not.toHaveClass('text-ink2')
    expect(harbor).toHaveTextContent('No email yet')
    expect(within(harbor).getByText('0')).toHaveClass('text-ink2')
    expect(screen.getByText('2 clients')).toBeInTheDocument()
    expect(server.calls(LIST)[0].query).toEqual({ kind: 'clients', page: '1', limit: '50', order: 'display_name' })
    expect(screen.queryByTestId('load-more')).not.toBeInTheDocument()

    expect(within(acme).getByRole('link', { name: 'Acme Studio' })).toHaveAttribute('href', '/clients/12')
    await user.click(within(acme).getByRole('link', { name: 'Acme Studio' }))
    expect(location()).toBe('/clients/12')
  })

  it('has a tab for everyone, where clients are marked and the others open their form', async () => {
    const { server, user, location } = renderContacts(byKind)
    await screen.findByRole('table')
    await user.click(screen.getByRole('tab', { name: 'Everyone' }))
    expect(location()).toBe('/settings/clients?tab=everyone')
    const client = await screen.findByTestId('contact-12')
    expect(client).toHaveAttribute('href', '/clients/12?tab=everyone')
    expect(within(client).getByText('Client')).toBeInTheDocument()
    const other = screen.getByTestId('contact-13')
    expect(other).toHaveAttribute('href', '/settings/clients/13?tab=everyone')
    expect(other).toHaveTextContent('Mike Rosner')
    expect(other).toHaveTextContent('555-0100')
    expect(within(other).queryByText('Client')).toBeNull()
    expect(screen.getByText('2 contacts')).toBeInTheDocument()
    expect(server.calls(LIST).at(-1)?.query.kind).toBe('all')
  })

  it('has a tab for the archived ones, which says since when', async () => {
    const { server } = renderContacts(byKind, '/settings/clients?tab=archived')
    const row = await screen.findByTestId('contact-16')
    expect(row).toHaveAttribute('href', '/clients/16?tab=archived')
    expect(row).toHaveTextContent('Archived Dec 3, 2026')
    expect(within(row).queryByText('Client')).toBeNull()
    expect(screen.getByText('1 archived')).toBeInTheDocument()
    expect(server.calls(LIST)[0].query.kind).toBe('archived')
  })

  it('leads to the right form for somebody new', async () => {
    const { user } = renderContacts(byKind)
    expect(await screen.findByRole('link', { name: 'New client' })).toHaveAttribute('href', '/settings/clients/new')
    await user.click(screen.getByRole('tab', { name: 'Everyone' }))
    expect(screen.getByRole('link', { name: 'New contact' })).toHaveAttribute('href', '/settings/clients/new?kind=contact&tab=everyone')
    await user.click(screen.getByRole('tab', { name: 'Archived' }))
    expect(screen.queryByTestId('new-contact')).toBeNull()
  })

  it('never shows the contacts of one tab under another while that one loads', async () => {
    let answer: (reply: Reply) => void = () => {}
    const { user } = renderContacts((request) => (request.query.kind === 'all' ? new Promise<Reply>((resolve) => (answer = resolve)) : page([ACME])))
    await screen.findByRole('table')
    await user.click(screen.getByRole('tab', { name: 'Everyone' }))
    expect(screen.queryByText('Acme Studio')).toBeNull()
    expect(screen.getByText('Loading your clients…')).toBeInTheDocument()
    await act(async () => answer(page([MIKE])))
    expect(await screen.findByTestId('contact-13')).toBeInTheDocument()
  })

  it('keeps the search when the tab changes, and both survive Back', async () => {
    const { user, location, router, server } = renderContacts(byKind, '/settings/clients?search=acme')
    await screen.findByRole('table')
    expect(screen.getByPlaceholderText('Search clients')).toHaveValue('acme')
    await user.click(screen.getByRole('tab', { name: 'Everyone' }))
    expect(location()).toBe('/settings/clients?tab=everyone&search=acme')
    expect(screen.getByPlaceholderText('Search contacts')).toHaveValue('acme')
    await user.click(await screen.findByTestId('contact-13'))
    expect(location()).toBe('/settings/clients/13?tab=everyone&search=acme')
    await act(() => router.navigate(-1))
    expect(location()).toBe('/settings/clients?tab=everyone&search=acme')
    expect(await screen.findByPlaceholderText('Search contacts')).toHaveValue('acme')
    expect(server.calls(LIST).at(-1)?.query).toMatchObject({ kind: 'all', search: 'acme' })
  })

  it('takes a text with it that was typed just before the tab changed', async () => {
    const { user, location } = renderContacts(byKind)
    await screen.findByRole('table')
    await user.type(screen.getByPlaceholderText('Search clients'), 'mill')
    await user.click(screen.getByRole('tab', { name: 'Archived' }))
    expect(location()).toBe('/settings/clients?tab=archived&search=mill')
    expect(screen.getByPlaceholderText('Search archived')).toHaveValue('mill')
  })

  it('names a contact without any name', async () => {
    renderContacts(page([makeContact({ id: 14, name: '' })]), '/settings/clients?tab=everyone')
    expect(await screen.findByTestId('contact-14')).toHaveTextContent('No name')
  })

  it.each([
    ['', 'No clients yet', 'Add the people you do work for. A contact becomes a client when it gets its first project, too.', 'New client'],
    ['?tab=everyone', 'No contacts yet', 'Everyone you pay or bill ends up here. Adding an entry adds its contact too.', 'New contact'],
    ['?tab=archived', 'Nothing archived', 'Clients you are done with can rest here, with their history.', null],
  ])('says so when %j has nobody, and offers no search', async (query, title, message, button) => {
    renderContacts(page([]), `/settings/clients${query}`)
    expect(await screen.findByText(title)).toBeInTheDocument()
    expect(screen.getByText(message)).toBeInTheDocument()
    expect(screen.queryByPlaceholderText(/^Search/)).not.toBeInTheDocument()
    if (button) expect(screen.getByRole('link', { name: button })).toBeInTheDocument()
    else expect(screen.queryByTestId('new-contact')).toBeNull()
  })

  it.each([
    ['?search=zzz', 'Try a shorter word, or look under Everyone.'],
    ['?tab=archived&search=zzz', 'Try a shorter word, or look under Everyone.'],
    ['?tab=everyone&search=zzz', 'Try a shorter word, or add them.'],
  ])('starts from the search in the address and says when nobody matches %s', async (query, message) => {
    const { server } = renderContacts(page([]), `/settings/clients${query}`)
    expect(await screen.findByText('Nobody by that name')).toBeInTheDocument()
    expect(screen.getByText(message)).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/^Search/)).toHaveValue('zzz')
    expect(server.calls(LIST)[0].query.search).toBe('zzz')
  })

  it('asks the server once typing pauses, and keeps the search in the address', async () => {
    const { server, user, location } = renderContacts((request) => (request.query.search ? page([ACME], { total: 1 }) : page([ACME, HARBOR])))
    await screen.findByText('Harbor Print Co')
    await user.type(screen.getByPlaceholderText('Search clients'), 'acme')
    expect(location()).toBe('/settings/clients')
    await waitFor(() => expect(location()).toBe('/settings/clients?search=acme'), { timeout: SEARCH_PAUSE_MS * 5 })
    await waitFor(() => expect(screen.queryByText('Harbor Print Co')).not.toBeInTheDocument())
    expect(screen.getByText('1 found')).toBeInTheDocument()
    const searches = server.calls(LIST).filter((request) => request.query.search)
    expect(searches).toHaveLength(1)
    expect(searches[0].query).toMatchObject({ kind: 'clients', search: 'acme', page: '1' })
  })

  it('searches at once on Enter, and drops the search when the field is cleared', async () => {
    const { user, location } = renderContacts(byKind)
    await screen.findByRole('table')
    await user.type(screen.getByPlaceholderText('Search clients'), ' ros {Enter}')
    expect(location()).toBe('/settings/clients?search=ros')
    await user.clear(screen.getByPlaceholderText('Search clients'))
    await user.keyboard('{Enter}')
    expect(location()).toBe('/settings/clients')
  })

  it('keeps the field when a search that found nobody is cleared', async () => {
    let answer: (reply: Reply) => void = () => {}
    const everyone = new Promise<Reply>((resolve) => {
      answer = resolve
    })
    const { user } = renderContacts(({ query }) => (query.search ? page([]) : everyone), '/settings/clients?tab=everyone&search=zzz')
    await screen.findByText('Nobody by that name')
    await user.clear(screen.getByPlaceholderText('Search contacts'))
    await user.keyboard('{Enter}')
    expect(screen.getByPlaceholderText('Search contacts')).toHaveFocus()
    expect(screen.queryByText('No contacts yet')).toBeNull()
    await act(async () => answer(page([ACME])))
    expect(await screen.findByText('Acme Studio')).toBeInTheDocument()
  })

  it('loads the next page on request and adds it to the list', async () => {
    const { server, user } = renderContacts((request) => (request.query.page === '2' ? page([HARBOR], { total: 2 }) : page([ACME], { lastPage: false, total: 2 })))
    await screen.findByText('Acme Studio')
    expect(screen.queryByText('Harbor Print Co')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('load-more'))
    expect(await screen.findByText('Harbor Print Co')).toBeInTheDocument()
    expect(screen.getByText('Acme Studio')).toBeInTheDocument()
    expect(server.calls(LIST)[1].query).toMatchObject({ kind: 'clients', page: '2' })
    await waitFor(() => expect(screen.queryByTestId('load-more')).not.toBeInTheDocument())
  })

  it('offers a retry when the list does not load', async () => {
    const { server, user } = renderContacts(fail('The contacts are away.', 500))
    expect(await screen.findByText('The contacts are away.')).toBeInTheDocument()
    server.on({ [LIST]: page([ACME]) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Acme Studio')).toBeInTheDocument()
  })

  it('is closed to a member, and asks for nothing', async () => {
    const server = mockServer({ ...meRoute(ME_MEMBER), [`GET ${at('/members')}`]: json(SAM_OWNS) })
    renderScreen(<ContactsScreen />, { route: '/settings/clients' })
    expect(await screen.findByText('For the owner and admins')).toBeInTheDocument()
    expect(screen.queryByRole('tab')).toBeNull()
    expect(screen.queryByTestId('new-contact')).toBeNull()
    expect(server.calls(LIST)).toHaveLength(0)
  })
})

describe('useClientColumns', () => {
  /** A table with every column, also those that have no figures to show yet. */
  function Everything({ clients }: { clients: Contact[] }) {
    const { client, projects, unbilled, outstanding, open } = useClientColumns()
    return <DataTable label="Clients" columns={[client, projects, unbilled, outstanding, open]} rows={clients} rowKey={(row) => row.id} />
  }

  it('shows what each client can be billed for and owes, in the money of the business, with nothing in quiet ink', () => {
    renderScreen(<Everything clients={[ACME, HARBOR]} />, { money: { currency: 'EUR', locale: 'en-US' } })
    const [, acme, harbor] = screen.getAllByRole('row')
    expect(within(acme).getByText('€5,807.50')).not.toHaveClass('text-ink2')
    expect(within(acme).getByText('€3,890.11')).not.toHaveClass('text-ink2')
    expect(within(acme).queryByText(/late/)).toBeNull()
    expect(within(harbor).getByText('€0.00')).toHaveClass('text-ink2')
    expect(within(harbor).getByText('€1,200.00')).not.toHaveClass('text-ink2')
  })

  it('tells what is late in red, under the amount and, on a narrow window, under the name', () => {
    renderScreen(<Everything clients={[HARBOR]} />)
    const late = screen.getAllByText('$1,200.00 late')
    expect(late).toHaveLength(2)
    for (const line of late) expect(line).toHaveClass('text-out')
    expect(late[0]).toHaveClass('lg:hidden')
  })
})
