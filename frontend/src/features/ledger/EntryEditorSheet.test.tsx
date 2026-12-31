//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { fileFixture, rawEntryFixture } from '../../api/testing'
import type { EditorMode } from '../../app/shell-context'
import { renderScreen } from '../../test/render'
import { fail, json, mockServer, page, type Handler, type Reply } from '../../test/server'
import { EntryEditorSheet } from './EntryEditorSheet'
import { API } from './testing'

const ENTRY = `GET ${API}/ledger/912`

/** The lists the form reads once it is on screen. */
function routes(more: Record<string, Handler> = {}): Record<string, Handler> {
  return { [`GET ${API}/contacts`]: page([]), [`GET ${API}/categories`]: page([]), [`GET ${API}/labels`]: page([]), ...more }
}

/** Draws the sheet in one mode and returns the spy that closes it. */
function renderSheet(mode: EditorMode) {
  const onClose = vi.fn()
  const view = renderScreen(<EntryEditorSheet mode={mode} onClose={onClose} />)
  return { ...view, onClose }
}

describe('EntryEditorSheet: adding', () => {
  it('opens an empty form for income without asking the server for an entry', () => {
    const server = mockServer(routes())
    renderSheet({ kind: 'add', type: 'income' })
    expect(screen.getByRole('dialog', { name: 'Add income' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('You earned')
    expect(screen.getByLabelText('Amount')).toHaveValue('')
    expect(server.requests.filter((request) => request.path.includes('/ledger'))).toHaveLength(0)
  })

  it('opens an empty form for an expense', () => {
    mockServer(routes())
    renderSheet({ kind: 'add', type: 'expense' })
    expect(screen.getByRole('dialog', { name: 'Add expense' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('You spent')
  })
})

describe('EntryEditorSheet: changing', () => {
  it('waits for the entry, then fills the form with it', async () => {
    let answer: (reply: Reply) => void = () => {}
    const server = mockServer(routes({ [ENTRY]: () => new Promise<Reply>((resolve) => (answer = resolve)) }))
    renderSheet({ kind: 'edit', id: 912 })
    expect(screen.getByRole('dialog', { name: 'Edit entry' })).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Loading the entry…' })).toBeInTheDocument()
    expect(screen.queryByTestId('entry-save')).not.toBeInTheDocument()

    answer(json(rawEntryFixture({ files: [fileFixture({ id: 120 })] })))
    expect(await screen.findByLabelText('Amount')).toHaveValue('84.12')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('You spent')
    expect(screen.getByTestId('entry-save')).toHaveTextContent('Save changes')
    expect(screen.getByRole('button', { name: 'Category: Supplies' })).toBeInTheDocument()
    expect(screen.getAllByTestId('upload')).toHaveLength(1)
    expect(server.calls(ENTRY)).toHaveLength(1)
  })

  it('opens an income entry as income', async () => {
    mockServer(routes({ [ENTRY]: json(rawEntryFixture({ amount: 250, category: { id: 3, name: 'Sales', type: '2' } })) }))
    renderSheet({ kind: 'edit', id: 912 })
    expect(await screen.findByLabelText('Amount')).toHaveValue('250.00')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('You earned')
  })

  it('says why the entry did not load, and loads it at a second try', async () => {
    const server = mockServer(routes({ [ENTRY]: fail('The server is having a bad day.', 500) }))
    const { user } = renderSheet({ kind: 'edit', id: 912 })
    expect(await screen.findByRole('alert')).toHaveTextContent('The server is having a bad day.')
    expect(screen.queryByTestId('entry-save')).not.toBeInTheDocument()
    server.on({ [ENTRY]: json(rawEntryFixture()) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByLabelText('Amount')).toHaveValue('84.12')
    expect(server.calls(ENTRY)).toHaveLength(2)
  })

  it('closes from the wait and from the failure', async () => {
    mockServer(routes({ [ENTRY]: fail('Ledger entry not found.') }))
    const { user, onClose } = renderSheet({ kind: 'edit', id: 912 })
    await screen.findByRole('alert')
    await user.click(screen.getByTestId('close'))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })
})
