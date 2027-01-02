//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { projectRowFixture, timeSettingsFixture } from '../../api/testing'
import type { Contact } from '../../api/types'
import { renderScreen } from '../../test/render'
import { fail, json, mockServer, NO_CONTENT, page, type Handler } from '../../test/server'
import { at, makeContact, ME_MEMBER, meRoute, SAM_OWNS } from '../more/testData'
import { ClientFigures, ClientScreen, NewInvoiceLink, NewProjectLink } from './ClientScreen'
import { ACME, CLIENT, LEO, MAY, PEOPLE } from './testData'

const PROJECTS = `GET ${at('/projects')}`
const ARCHIVED = { ...ACME, archived_at: '2026-12-03T12:00:00Z' }

/** Opens the page of client 12. */
function renderClient(client: Contact = ACME, routes: Record<string, Handler> = {}, route = '/clients/12') {
  const server = mockServer({ ...meRoute(), [CLIENT]: json(client), [PEOPLE]: json([LEO, MAY]), [PROJECTS]: page([]), [`GET ${at('/time-settings')}`]: json(timeSettingsFixture()), ...routes })
  return { server, ...renderScreen(<ClientScreen />, { route, path: '/clients/:id' }) }
}

/** Returns the section under a heading. */
function section(title: string) {
  return within(screen.getByRole('heading', { name: new RegExp(`^${title}`) }).closest('section') as HTMLElement)
}

describe('ClientScreen', () => {
  it('shows who the client is, with links to write and to call', async () => {
    renderClient()
    expect(screen.getByText('Loading the client…')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 1, name: 'Acme Studio' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'ana@example.com' })).toHaveAttribute('href', 'mailto:ana@example.com')
    expect(screen.getByRole('link', { name: '503 555 0142' })).toHaveAttribute('href', 'tel:5035550142')
    expect(screen.getByTestId('edit-client')).toHaveAttribute('href', '/settings/clients/12')
    expect(document.title).toContain('Acme Studio')
    expect(screen.queryByTestId('archived-note')).toBeNull()
  })

  it('has the contact first among the people, and says who gets the invoices', async () => {
    renderClient()
    await screen.findByText('Leo Park')
    const rows = section('People').getAllByRole('link')
    expect(rows.map((row) => row.textContent)).toEqual(['Ana Ruizana@example.comGets invoices', 'Leo ParkAccounts · leo@example.comGets invoices', 'May Lin'])
    for (const row of rows) expect(row).toHaveAttribute('href', '/settings/clients/12')
    expect(section('People').getByText('3')).toBeInTheDocument()
  })

  it('shows the address as it stands on a letter', async () => {
    renderClient()
    const address = await screen.findByTestId('client-address')
    expect([...address.children].map((line) => line.textContent)).toEqual(['22 Mill Road', 'Suite 4', 'Portland, OR 97201', 'United States'])
  })

  it('offers to add what is missing', async () => {
    renderClient(makeContact({ id: 12, name: 'Harbor Print Co', is_client: true, country: 'United States' }), { [PEOPLE]: json([]) })
    expect(await screen.findByText(/No address yet\. It prints on their invoices\./)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Add one' })).toHaveAttribute('href', '/settings/clients/12')
    expect(section('People').getByRole('link')).toHaveTextContent(/^Harbor Print CoNo email yet$/)
  })

  it('draws nothing that leads to a screen the app does not have', async () => {
    const { server } = renderClient()
    await screen.findByText('Leo Park')
    for (const text of ['New invoice', 'See all', 'Invoices', 'outstanding']) expect(screen.queryByText(text)).toBeNull()
    expect(server.requests.some((request) => request.path.includes('/invoices'))).toBe(false)
  })

  it('has the projects of the client, what can be billed, and the way to a new one', async () => {
    const { server } = renderClient(ACME, { [PROJECTS]: (request) => page(request.query.status === 'archived' ? [] : [projectRowFixture()]) })
    expect(await screen.findByRole('link', { name: /Website refresh/ })).toHaveAttribute('href', '/projects/41')
    expect(section('Projects').getByText('1')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'New project' })).toHaveAttribute('href', '/projects/new?client=12')
    expect(screen.getByRole('definition')).toHaveTextContent('$5,807.50')
    expect(server.calls(PROJECTS).every((call) => call.query.client_id === '12')).toBe(true)
  })

  it('starts no new project for an archived client', async () => {
    renderClient(ARCHIVED)
    await screen.findByTestId('archived-note')
    expect(screen.queryByRole('link', { name: 'New project' })).toBeNull()
  })

  it('keeps the rest of the page when the people do not load, and tries them again', async () => {
    const { server, user } = renderClient(ACME, { [PEOPLE]: fail('Busy.', 500) })
    expect(await screen.findByText('These did not load.')).toBeInTheDocument()
    expect(screen.getByTestId('client-address')).toBeInTheDocument()
    expect(section('People').getByText('Ana Ruiz')).toBeInTheDocument()
    server.on({ [PEOPLE]: json([LEO]) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Leo Park')).toBeInTheDocument()
  })

  it('goes back to the tab and the search it was opened from', async () => {
    renderClient(ACME, {}, '/clients/12?tab=everyone&search=acme')
    await screen.findByRole('heading', { level: 1, name: 'Acme Studio' })
    expect(screen.getByTestId('back')).toHaveAttribute('href', '/settings/clients?tab=everyone&search=acme')
    expect(screen.getByTestId('edit-client')).toHaveAttribute('href', '/settings/clients/12?tab=everyone&search=acme')
  })

  it('sends a contact that is not a client to its form', async () => {
    const { location, router } = renderClient({ ...ACME, is_client: false }, {}, '/clients/12?tab=everyone')
    await waitFor(() => expect(location()).toBe('/settings/clients/12?tab=everyone'))
    expect(router.state.historyAction).toBe('REPLACE')
  })

  it('stays with a contact that became a client since it was loaded', async () => {
    const { server, router, location } = renderClient({ ...ACME, is_client: false })
    await waitFor(() => expect(location()).toBe('/settings/clients/12'))
    server.on({ [CLIENT]: json(ACME) })
    await act(() => router.navigate('/clients/12'))
    expect(await screen.findByTestId('edit-client')).toBeInTheDocument()
    expect(location()).toBe('/clients/12')
  })

  it.each([
    ['the older answer', fail('Contact not found.', 400)],
    ['a 404', fail('Not there.', 404)],
  ])('says so when there is no such client, by %s', async (_what, answer) => {
    renderClient(ACME, { [CLIENT]: answer })
    expect(await screen.findByText('We could not find that client.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to your clients' })).toHaveAttribute('href', '/settings/clients')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('asks the server nothing for an address that names no client', async () => {
    const { server } = renderClient(ACME, {}, '/clients/abc')
    expect(await screen.findByText('We could not find that client.')).toBeInTheDocument()
    expect(server.requests.map((request) => request.path)).toEqual(['/oauth/me'])
  })

  it('offers a retry when the client does not load', async () => {
    const { server, user } = renderClient(ACME, { [CLIENT]: fail('Busy.', 503) })
    expect(await screen.findByText('Busy.')).toBeInTheDocument()
    server.on({ [CLIENT]: json(ACME) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Acme Studio' })).toBeInTheDocument()
  })

  it('is closed to a member, and asks for nothing', async () => {
    const { server } = renderClient(ACME, { ...meRoute(ME_MEMBER), [`GET ${at('/members')}`]: json(SAM_OWNS) })
    expect(await screen.findByText('For the owner and admins')).toBeInTheDocument()
    expect(screen.queryByText('Acme Studio')).toBeNull()
    expect(server.requests.some((request) => request.path.includes('/contacts'))).toBe(false)
  })
})

describe('the menu of a client', () => {
  /** Opens the menu and presses one of its items. */
  async function choose({ user }: Pick<ReturnType<typeof renderClient>, 'user'>, item: string) {
    await user.click(await screen.findByRole('button', { name: 'More for Acme Studio' }))
    await user.click(screen.getByRole('menuitem', { name: item }))
  }

  it('archives the client, which then has the note and a way back', async () => {
    const rendered = renderClient(ACME, { [`POST ${at('/contacts/12/archive')}`]: json(ARCHIVED), [`POST ${at('/contacts/12/restore')}`]: json(ACME) })
    await choose(rendered, 'Archive')
    rendered.server.on({ [CLIENT]: json(ARCHIVED) })
    await rendered.user.click(screen.getByTestId('dialog-confirm'))
    const note = await screen.findByTestId('archived-note')
    expect(note).toHaveTextContent('Archived on Dec 3, 2026. Their history is all here. Bring them back to start a new project.')
    expect(rendered.location()).toBe('/clients/12')

    rendered.server.on({ [CLIENT]: json(ACME) })
    await rendered.user.click(within(note).getByRole('button', { name: 'Restore' }))
    await waitFor(() => expect(screen.queryByTestId('archived-note')).toBeNull())
    expect(screen.getByText('Welcome back, Acme Studio.')).toBeInTheDocument()
    // The button that was pressed is gone.
    await waitFor(() => expect(screen.getByRole('button', { name: 'More for Acme Studio' })).toHaveFocus())
  })

  it('has Restore in place of Archive for an archived client, and keeps Edit', async () => {
    const { user } = renderClient(ARCHIVED)
    await user.click(await screen.findByRole('button', { name: 'More for Acme Studio' }))
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Restore', 'Delete'])
    expect(screen.getByTestId('edit-client')).toBeInTheDocument()
  })

  it('gives the keyboard back to the menu button after a question', async () => {
    const rendered = renderClient()
    await choose(rendered, 'Archive')
    await rendered.user.click(screen.getByTestId('dialog-cancel'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'More for Acme Studio' })).toHaveFocus())
  })

  it('deletes the client and goes back to the list, without asking for it again', async () => {
    const rendered = renderClient(ACME, { [`DELETE ${at('/contacts/12')}`]: NO_CONTENT }, '/clients/12?search=acme')
    await choose(rendered, 'Delete')
    await rendered.user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(rendered.location()).toBe('/settings/clients?search=acme'))
    expect(rendered.server.calls(CLIENT)).toHaveLength(1)
    expect(rendered.server.calls(PEOPLE)).toHaveLength(1)
  })

  it('stays when the client is in use', async () => {
    const rendered = renderClient(ACME, { [`DELETE ${at('/contacts/12')}`]: { status: 409, body: { error: 'In use.', code: 'in_use', details: { projects: 5 } } } })
    await choose(rendered, 'Delete')
    await rendered.user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByText('Acme Studio stays')).toBeInTheDocument()
    await rendered.user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(rendered.location()).toBe('/clients/12')
  })
})

describe('ClientFigures', () => {
  it('has the two figures in the money of the business, and what is late only when there is some', () => {
    const { unmount } = renderScreen(<ClientFigures client={ACME} />, { money: { currency: 'EUR', locale: 'de-DE' } })
    expect(screen.getAllByRole('definition').map((figure) => figure.textContent)).toEqual(['5.807,50\u00a0€', '3.890,11\u00a0€'])
    expect(screen.queryByText('late')).toBeNull()
    unmount()
    const noInvoices = renderScreen(<ClientFigures client={{ ...ACME, late_cents: 120000 }} hasInvoices={false} />)
    expect(screen.getAllByRole('definition').map((figure) => figure.textContent)).toEqual(['$5,807.50'])
    noInvoices.unmount()
    renderScreen(<ClientFigures client={{ ...ACME, late_cents: 120000 }} />)
    expect(screen.getByText('$1,200.00')).toHaveClass('text-out')
    expect(screen.getByText('late')).toBeInTheDocument()
  })
})

describe('the ways to new work', () => {
  it('start a project and an invoice for this client', () => {
    renderScreen(
      <>
        <NewProjectLink client={ACME} />
        <NewInvoiceLink client={ACME} />
      </>,
    )
    expect(screen.getByRole('link', { name: 'New project' })).toHaveAttribute('href', '/projects/new?client=12')
    expect(screen.getByRole('link', { name: 'New invoice' })).toHaveAttribute('href', '/invoices/new?client=12')
  })

  it('leave an archived client only the invoice', () => {
    renderScreen(
      <>
        <NewProjectLink client={ARCHIVED} />
        <NewInvoiceLink client={ARCHIVED} />
      </>,
    )
    expect(screen.queryByRole('link', { name: 'New project' })).toBeNull()
    expect(screen.getByRole('link', { name: 'New invoice' })).toBeInTheDocument()
  })
})
