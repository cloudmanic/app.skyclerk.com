//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Contact } from '../../api/types'
import { Sheet } from '../../design/screen'
import { ApiError } from '../../lib/api'
import { renderScreen } from '../../test/render'
import { fail, mockServer, page } from '../../test/server'
import { at, makeContact } from '../more/testData'
import { ClientPicker } from './ClientPicker'
import { ACME } from './testData'

const CONTACTS = `GET ${at('/contacts')}`
const BLUEBIRD = makeContact({ id: 13, name: 'Bluebird Coffee', is_client: true })
const PAT = makeContact({ id: 14, name: '', first_name: 'Pat', last_name: 'Blum', email: 'pat@example.com', is_client: false })
const DEPOT = makeContact({ id: 15, name: 'Blue Depot', is_client: false })

/** A pretend list that searches by name and knows who is a client, as the server does. */
function searching(contacts: Contact[] = [ACME, BLUEBIRD, PAT, DEPOT]) {
  return ({ query }: { query: Record<string, string> }) => {
    const text = (query.search ?? '').toLowerCase()
    return page(contacts.filter((contact) => (query.kind === 'all' || contact.is_client) && `${contact.name} ${contact.first_name} ${contact.last_name}`.toLowerCase().includes(text)), { limit: 50 })
  }
}

interface DrawOptions {
  selectedId?: number | null
  others?: boolean
  onAddNew?: (name: string) => Promise<void>
}

/** Draws the picker in a sheet, as a form does. */
function draw({ selectedId = null, others, onAddNew }: DrawOptions = {}) {
  const onPick = vi.fn()
  const view = renderScreen(
    <Sheet label="Client" onClose={() => {}}>
      <ClientPicker selectedId={selectedId} others={others} onPick={onPick} onAddNew={onAddNew} />
    </Sheet>,
  )
  return { ...view, onPick }
}

/** The search box. */
const box = () => screen.getByRole('searchbox')

describe('ClientPicker', () => {
  it('lists the clients only, marks the chosen one and reports the one that is picked', async () => {
    const server = mockServer({ [CONTACTS]: searching() })
    const { user, onPick } = draw({ selectedId: 12, others: true })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Who is it for?')
    expect(await screen.findByRole('radio', { name: /Acme Studio/ })).toBeChecked()
    expect(screen.getAllByRole('radio')).toHaveLength(2)
    expect(server.calls(CONTACTS).map((call) => call.query.kind)).toEqual(['clients'])
    await user.click(screen.getByRole('radio', { name: /Bluebird Coffee/ }))
    expect(onPick).toHaveBeenCalledExactlyOnceWith(BLUEBIRD)
  })

  it('also finds the other contacts once something is typed', async () => {
    mockServer({ [CONTACTS]: searching() })
    const { user, onPick } = draw({ others: true })
    await screen.findByTestId('client-12')
    expect(screen.queryByText('Other contacts')).toBeNull()
    await user.type(box(), 'blu')
    expect(await screen.findByRole('heading', { name: 'Other contacts' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByRole('radio').map((row) => row.dataset.testid)).toEqual(['client-13', 'client-14', 'client-15']))
    await user.click(screen.getByRole('radio', { name: /Pat Blum/ }))
    expect(onPick).toHaveBeenCalledExactlyOnceWith(PAT)
  })

  it('asks for clients only when the others are not offered', async () => {
    const server = mockServer({ [CONTACTS]: searching() })
    const { user } = draw()
    await screen.findByTestId('client-12')
    await user.type(box(), 'blu')
    await waitFor(() => expect(screen.getAllByRole('radio')).toHaveLength(1))
    expect(server.calls(CONTACTS).every((call) => call.query.kind === 'clients')).toBe(true)
    expect(screen.queryByTestId('client-add-new')).toBeNull()
  })

  it('adds what was typed, once', async () => {
    mockServer({ [CONTACTS]: searching() })
    let done = () => {}
    const onAddNew = vi.fn(() => new Promise<void>((resolve) => (done = resolve)))
    const { user } = draw({ others: true, onAddNew })
    await screen.findByTestId('client-12')
    expect(screen.queryByTestId('client-add-new')).toBeNull()
    await user.type(box(), ' Cedar Dental ')
    const add = screen.getByRole('button', { name: 'Add "Cedar Dental"' })
    await user.dblClick(add)
    expect(onAddNew).toHaveBeenCalledExactlyOnceWith('Cedar Dental')
    expect(add).toBeDisabled()
    done()
    await waitFor(() => expect(add).toBeEnabled())
  })

  it('takes no other client while one is added', async () => {
    mockServer({ [CONTACTS]: searching() })
    const { user, onPick } = draw({ onAddNew: () => new Promise<void>(() => {}) })
    await user.type(box(), 'Blue')
    await waitFor(() => expect(screen.getAllByRole('radio')).toHaveLength(1))
    await user.click(screen.getByTestId('client-add-new'))
    await user.click(screen.getByRole('radio', { name: /Bluebird Coffee/ }))
    expect(onPick).not.toHaveBeenCalled()
  })

  it('says why it could not be added, until something else is typed', async () => {
    mockServer({ [CONTACTS]: searching() })
    const onAddNew = vi.fn(() => Promise.reject(new ApiError(400, 'A contact with this name already exists.')))
    const { user } = draw({ onAddNew })
    await user.type(box(), 'Acme Studio')
    await user.click(screen.getByTestId('client-add-new'))
    expect(await screen.findByRole('alert')).toHaveTextContent('A contact with this name already exists.')
    await user.type(box(), '2')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says that there is nobody, before and after a search', async () => {
    mockServer({ [CONTACTS]: searching([]) })
    const { user } = draw({ others: true, onAddNew: () => Promise.resolve() })
    expect(await screen.findByText('No clients yet')).toBeInTheDocument()
    await user.type(box(), 'zzz')
    expect(await screen.findByText('Nobody by that name')).toBeInTheDocument()
  })

  it('loads the next clients', async () => {
    mockServer({ [CONTACTS]: ({ query }) => page(query.page === '2' ? [BLUEBIRD] : [ACME], { limit: 50, lastPage: query.page === '2', total: 2 }) })
    const { user } = draw()
    await user.click(await screen.findByTestId('load-more'))
    expect(await screen.findByTestId('client-13')).toBeInTheDocument()
    expect(screen.queryByTestId('load-more')).toBeNull()
  })

  it('can try again when the list did not load', async () => {
    let isUp = false
    mockServer({ [CONTACTS]: (request) => (isUp ? searching()(request) : fail('Not now.', 500)) })
    const { user } = draw()
    expect(await screen.findByText('Not now.')).toBeInTheDocument()
    isUp = true
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('client-12')).toBeInTheDocument()
  })
})
