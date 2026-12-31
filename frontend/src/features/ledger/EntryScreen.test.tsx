//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { contactFixture, fileFixture, rawEntryFixture } from '../../api/testing'
import { renderScreen } from '../../test/render'
import { fail, json, mockServer, NO_CONTENT, page, type Handler } from '../../test/server'
import { EntryScreen } from './EntryScreen'
import { API, rawActivity } from './testing'

const NOON = new Date(2026, 11, 14, 12).toISOString()

/** An expense with every optional part: a person behind the company, labels, a note, files and a place. */
const FULL = rawEntryFixture({
  date: NOON,
  contact: contactFixture({ name: 'Home Depot', first_name: 'Pat', last_name: 'Miller' }),
  labels: [
    { id: 4, name: 'Shop' },
    { id: 7, name: 'Travel' },
  ],
  files: [fileFixture(), fileFixture({ id: 121, name: 'lunch.jpg', type: 'image/jpeg' })],
  lat: 44.0582,
  lon: -121.3153,
})

/** Income with none of them. */
const BARE = rawEntryFixture({ id: 913, amount: 250, date: NOON, category: { id: 3, name: 'Sales', type: '2' }, contact: contactFixture({ id: 52, name: '', first_name: 'Jane', last_name: 'Doe' }), labels: [], files: [], note: '', lat: 0, lon: 0 })

/** Starts the pretend server with one entry and its history. */
function startServer(entry: Record<string, unknown> = FULL, more: Record<string, Handler> = {}) {
  return mockServer({ [`GET ${API}/ledger/${String(entry.id)}`]: json(entry), [`GET ${API}/activities`]: page([rawActivity(31)]), ...more })
}

/** Draws the entry screen at an address. */
function renderEntry(route = '/ledger/912', shell = {}) {
  return renderScreen(<EntryScreen />, { route, path: '/ledger/:id', shell })
}

afterEach(() => vi.useRealTimers())

describe('EntryScreen: what it shows', () => {
  it('shows an expense in red with its minus, and says "spent on"', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 29), toFake: ['Date'] })
    startServer()
    renderEntry()
    const amount = await screen.findByTestId('entry-amount')
    expect(within(amount).getByRole('img')).toHaveAccessibleName('−$84.12')
    expect(amount).toHaveAttribute('data-flow', 'out')
    expect(screen.getByTestId('entry-sentence')).toHaveTextContent('spent on Mon, Dec 14')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Money out')
    expect(document.title).toBe('Skyclerk | Money out')
  })

  it('shows income in green with its plus, and says "earned on"', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 29), toFake: ['Date'] })
    startServer(BARE)
    renderEntry('/ledger/913')
    const amount = await screen.findByTestId('entry-amount')
    expect(within(amount).getByRole('img')).toHaveAccessibleName('+$250.00')
    expect(amount).toHaveAttribute('data-flow', 'in')
    expect(screen.getByTestId('entry-sentence')).toHaveTextContent('earned on Mon, Dec 14')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Money in')
  })

  it('writes the amount in the money of the business', async () => {
    startServer()
    renderScreen(<EntryScreen />, { route: '/ledger/912', path: '/ledger/:id', money: { currency: 'EUR', locale: 'de-DE' } })
    const amount = await screen.findByTestId('entry-amount')
    expect(within(amount).getByRole('img').getAttribute('aria-label')).toMatch(/^−84,12\s€$/)
  })

  it('shows every part an entry can have', async () => {
    startServer()
    renderEntry()
    expect(await screen.findByTestId('entry-contact')).toHaveTextContent('Home Depot')
    expect(screen.getByText('Pat Miller')).toBeInTheDocument()
    expect(screen.getByTestId('entry-category')).toHaveTextContent('Supplies')
    expect(screen.getByText('Labels')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Label Shop' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Label Travel' })).toBeInTheDocument()
    expect(screen.getByText('Mon, Dec 14, 2026')).toBeInTheDocument()
    expect(screen.getByTestId('entry-note')).toHaveTextContent('Shelving for the shop')
    expect(screen.getByRole('heading', { name: '2 files' })).toBeInTheDocument()
    expect(screen.getByTitle('Map of where this entry was added')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open in Maps' })).toHaveAttribute('href', 'https://www.google.com/maps?q=44.0582,-121.3153')
    expect(await screen.findByTestId('activity-31')).toBeInTheDocument()
  })

  it('leaves out the parts an entry does not have', async () => {
    startServer(BARE, { [`GET ${API}/activities`]: page([]) })
    renderEntry('/ledger/913')
    expect(await screen.findByTestId('entry-contact')).toHaveTextContent('Jane Doe')
    expect(screen.getAllByText('Jane Doe')).toHaveLength(1)
    expect(screen.getByText('Labels').nextElementSibling).toHaveTextContent('None')
    expect(screen.queryByTestId('entry-note')).not.toBeInTheDocument()
    expect(screen.queryByTestId('entry-files')).not.toBeInTheDocument()
    expect(screen.queryByTestId('entry-place')).not.toBeInTheDocument()
    expect(await screen.findByText('Nothing recorded for this entry.')).toBeInTheDocument()
  })

  it('says "Label" for one label', async () => {
    startServer(rawEntryFixture({ date: NOON }))
    renderEntry()
    await screen.findByTestId('entry-contact')
    expect(screen.getByText('Label')).toBeInTheDocument()
  })

  it('asks for the history of this entry', async () => {
    const server = startServer()
    renderEntry()
    await screen.findByTestId('activity-31')
    expect(server.calls(`GET ${API}/activities`)[0].query.ledger_id).toBe('912')
  })

  it('goes back to the list with the filters it came from', async () => {
    startServer()
    renderEntry('/ledger/912?type=expense&year=2026')
    await screen.findByTestId('entry-contact')
    expect(screen.getByTestId('back')).toHaveAttribute('href', '/ledger?type=expense&year=2026')
  })
})

describe('EntryScreen: waiting and failing', () => {
  it('shows a wait while the entry loads', () => {
    startServer(FULL, { [`GET ${API}/ledger/912`]: () => new Promise(() => {}) })
    renderEntry()
    expect(screen.getByRole('status', { name: 'Loading the entry…' })).toBeInTheDocument()
    expect(screen.queryByTestId('entry-edit')).not.toBeInTheDocument()
  })

  it('says an entry is gone when the server does not know it', async () => {
    startServer(FULL, { [`GET ${API}/ledger/912`]: fail('Ledger entry not found.') })
    renderEntry('/ledger/912?type=expense')
    expect(await screen.findByText('This entry is gone')).toBeInTheDocument()
    expect(screen.getByTestId('entry-gone-back')).toHaveAttribute('href', '/ledger?type=expense')
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('entry-delete')).not.toBeInTheDocument()
  })

  it('says an entry is gone for an address that names none, without asking the server', () => {
    const server = mockServer()
    renderEntry('/ledger/abc')
    expect(screen.getByText('This entry is gone')).toBeInTheDocument()
    expect(server.requests).toHaveLength(0)
  })

  it('shows any other failure with a way to try again', async () => {
    const server = startServer(FULL, { [`GET ${API}/ledger/912`]: fail('The server is having a bad day.', 500) })
    const { user } = renderEntry()
    expect(await screen.findByRole('alert')).toHaveTextContent('The server is having a bad day.')
    expect(screen.queryByText('This entry is gone')).not.toBeInTheDocument()
    server.on({ [`GET ${API}/ledger/912`]: json(FULL) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('entry-contact')).toHaveTextContent('Home Depot')
  })
})

describe('EntryScreen: what it does', () => {
  it('opens the editor for this entry', async () => {
    startServer()
    const editEntry = vi.fn()
    const { user } = renderEntry('/ledger/912', { editEntry })
    await user.click(await screen.findByTestId('entry-edit'))
    expect(editEntry).toHaveBeenCalledWith(912)
  })

  it('opens the editor at once at the edit address, which becomes the entry address', async () => {
    startServer()
    const editEntry = vi.fn()
    const view = renderScreen(<EntryScreen />, { route: '/ledger/912/edit?type=expense', path: '/ledger/:id/edit', shell: { editEntry } })
    await waitFor(() => expect(view.location()).toBe('/ledger/912?type=expense'))
    expect(editEntry).toHaveBeenCalledTimes(1)
    expect(editEntry).toHaveBeenCalledWith(912)
  })

  it('asks before deleting and keeps the entry when the answer is no', async () => {
    const server = startServer()
    const { user, location } = renderEntry()
    await user.click(await screen.findByTestId('entry-delete'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Delete this entry?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Are you sure you want to delete this ledger entry?')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(server.requests.filter((request) => request.method === 'DELETE')).toHaveLength(0)
    expect(location()).toBe('/ledger/912')
    expect(screen.getByTestId('entry-contact')).toBeInTheDocument()
  })

  it('deletes the entry, says so, and goes back to the filtered list', async () => {
    const server = startServer(FULL, { [`DELETE ${API}/ledger/912`]: NO_CONTENT })
    const { user, location } = renderEntry('/ledger/912?type=expense')
    await user.click(await screen.findByTestId('entry-delete'))
    await user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(location()).toBe('/ledger?type=expense'))
    expect(server.calls(`DELETE ${API}/ledger/912`)).toHaveLength(1)
    expect(await screen.findByTestId('toast')).toHaveTextContent('Entry deleted.')
  })

  it('says why an entry was not deleted and stays on it', async () => {
    startServer(FULL, { [`DELETE ${API}/ledger/912`]: fail('This entry is locked.') })
    const { user, location } = renderEntry()
    await user.click(await screen.findByTestId('entry-delete'))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByText('The entry was not deleted')).toBeInTheDocument()
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('This entry is locked.')
    expect(location()).toBe('/ledger/912')
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(screen.getByTestId('entry-delete')).toBeEnabled()
  })

  it('shows every entry of the category, after a question', async () => {
    startServer()
    const { user, location } = renderEntry()
    await user.click(await screen.findByTestId('entry-category'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Show every entry in this category?')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(location()).toBe('/ledger/912')
    await user.click(screen.getByTestId('entry-category'))
    await user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(location()).toBe('/ledger?category=9'))
  })

  it('shows every entry with a label, after a question', async () => {
    startServer()
    const { user, location } = renderEntry()
    await user.click(await screen.findByRole('button', { name: 'Label Travel' }))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Show every entry with this label?')
    await user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(location()).toBe('/ledger?labels=7'))
  })

  it('fetches a fresh link before it opens a file', async () => {
    const fresh = { ...FULL, files: [fileFixture(), fileFixture({ id: 121, name: 'lunch.jpg', type: 'image/jpeg', url: 'https://cdn.test/121_lunch.jpg?sig=new' })] }
    let reads = 0
    const server = startServer(FULL, { [`GET ${API}/ledger/912`]: () => json(reads++ === 0 ? FULL : fresh) })
    const { user } = renderEntry()
    await user.click(await screen.findByRole('button', { name: 'Open lunch.jpg' }))
    const viewer = await screen.findByTestId('file-viewer')
    expect(server.calls(`GET ${API}/ledger/912`)).toHaveLength(2)
    expect(viewer.querySelector('img')).toHaveAttribute('src', 'https://cdn.test/121_lunch.jpg?sig=new')
  })
})
