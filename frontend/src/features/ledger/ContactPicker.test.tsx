//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { contactFixture } from '../../api/testing'
import type { EntryType } from '../../app/shell-context'
import { Sheet } from '../../design/screen'
import { renderScreen } from '../../test/render'
import { fail, mockServer, page, type Handler } from '../../test/server'
import { ContactPicker } from './ContactPicker'
import { API } from './testing'

const CONTACTS = `GET ${API}/contacts`
const ACME = contactFixture({ id: 61, name: 'Acme', first_name: 'Jane', last_name: 'Doe' })
const DEPOT = contactFixture({ id: 51, name: 'Home Depot' })
const PAT = contactFixture({ id: 62, name: '', first_name: 'Pat', last_name: 'Miller', email: 'pat@example.com' })

/** A pretend contact list that searches by name, as the server does. */
function searching(contacts = [ACME, DEPOT, PAT]): Handler {
  return (request) => {
    const text = (request.query.search ?? '').toLowerCase()
    return page(contacts.filter((contact) => `${contact.name} ${contact.first_name} ${contact.last_name}`.toLowerCase().includes(text)), { limit: 50 })
  }
}

/** Draws the picker inside a sheet, as the editor does. */
function renderPicker(type: EntryType = 'expense', selectedId: number | null = null) {
  const onPick = vi.fn()
  const onAddNew = vi.fn()
  const view = renderScreen(
    <Sheet label="Contact" onClose={() => {}}>
      <ContactPicker type={type} selectedId={selectedId} onPick={onPick} onAddNew={onAddNew} />
    </Sheet>,
  )
  return { ...view, onPick, onAddNew }
}

describe('ContactPicker', () => {
  it('asks who got paid for an expense and who paid for income', async () => {
    mockServer({ [CONTACTS]: searching() })
    renderPicker('expense')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Who got paid?')
    await screen.findByTestId('contact-61')
  })

  it('asks who paid for income', async () => {
    mockServer({ [CONTACTS]: searching() })
    renderPicker('income')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Who paid you?')
    await screen.findByTestId('contact-61')
  })

  it('shows the first contacts before anything is typed', async () => {
    const server = mockServer({ [CONTACTS]: searching() })
    renderPicker()
    expect(screen.getByRole('status', { name: 'Loading your contacts…' })).toBeInTheDocument()
    expect(await screen.findByTestId('contact-61')).toHaveTextContent('Acme')
    expect(screen.getByTestId('contact-61')).toHaveTextContent('Jane Doe')
    expect(screen.getByTestId('contact-62')).toHaveTextContent('Pat Miller')
    expect(screen.getByTestId('contact-62')).toHaveTextContent('pat@example.com')
    expect(server.calls(CONTACTS)[0].query).toEqual({ page: '1', limit: '50' })
  })

  it('lets the server search, once the typing stops', async () => {
    const server = mockServer({ [CONTACTS]: searching() })
    const { user } = renderPicker()
    await screen.findByTestId('contact-61')
    await user.type(screen.getByRole('searchbox', { name: 'Search contacts' }), 'depot')
    await waitFor(() => expect(screen.queryByTestId('contact-61')).not.toBeInTheDocument())
    expect(screen.getByTestId('contact-51')).toBeInTheDocument()
    expect(server.calls(CONTACTS).map((call) => call.query.search)).toEqual([undefined, 'depot'])
  })

  it('hands over the contact that is picked', async () => {
    mockServer({ [CONTACTS]: searching() })
    const { user, onPick } = renderPicker()
    await user.click(await screen.findByTestId('contact-51'))
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: 51, name: 'Home Depot' }))
  })

  it('marks the contact the entry has', async () => {
    mockServer({ [CONTACTS]: searching() })
    renderPicker('expense', 51)
    expect(await screen.findByTestId('contact-51')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('contact-61')).toHaveAttribute('aria-checked', 'false')
  })

  it('says so when the business has no contacts', async () => {
    mockServer({ [CONTACTS]: page([]) })
    renderPicker()
    expect(await screen.findByText('No contacts yet')).toBeInTheDocument()
    expect(screen.getByText('Add the first one and it stays on this list.')).toBeInTheDocument()
  })

  it('says so when nobody goes by the name, and starts a new contact with it', async () => {
    mockServer({ [CONTACTS]: searching() })
    const { user, onAddNew } = renderPicker()
    await screen.findByTestId('contact-61')
    await user.type(screen.getByRole('searchbox'), '  Zebra Supply ')
    expect(await screen.findByText('Nobody by that name')).toBeInTheDocument()
    await user.click(screen.getByTestId('contact-add-new'))
    expect(onAddNew).toHaveBeenCalledWith('Zebra Supply')
  })

  it('starts a new contact with nothing when nothing was typed', async () => {
    mockServer({ [CONTACTS]: searching() })
    const { user, onAddNew } = renderPicker()
    await screen.findByTestId('contact-61')
    await user.click(screen.getByTestId('contact-add-new'))
    expect(onAddNew).toHaveBeenCalledWith('')
  })

  it('loads more contacts when the list is long', async () => {
    const many = Array.from({ length: 60 }, (_, index) => contactFixture({ id: 100 + index, name: `Shop ${index + 1}` }))
    const server = mockServer({
      [CONTACTS]: (request) => {
        const number = Number(request.query.page ?? 1)
        return page(many.slice((number - 1) * 50, number * 50), { lastPage: number === 2, total: 60, limit: 50 })
      },
    })
    const { user } = renderPicker()
    await screen.findByTestId('contact-100')
    expect(screen.getAllByRole('radio')).toHaveLength(50)
    await user.click(screen.getByTestId('load-more'))
    await waitFor(() => expect(screen.getAllByRole('radio')).toHaveLength(60))
    expect(server.calls(CONTACTS).map((call) => call.query.page)).toEqual(['1', '2'])
    expect(screen.queryByTestId('load-more')).not.toBeInTheDocument()
  })

  it('shows why the contacts did not load and loads them at a second try', async () => {
    const server = mockServer({ [CONTACTS]: fail('The server is having a bad day.', 500) })
    const { user } = renderPicker()
    expect(await screen.findByRole('alert')).toHaveTextContent('The server is having a bad day.')
    server.on({ [CONTACTS]: searching() })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('contact-61')).toBeInTheDocument()
  })
})
