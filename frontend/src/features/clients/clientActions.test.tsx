//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import type { Contact } from '../../api/types'
import { ApiError } from '../../lib/api'
import { renderScreen } from '../../test/render'
import { fail, json, mockServer, NO_CONTENT, type Handler, type Reply } from '../../test/server'
import { at, makeContact } from '../more/testData'
import { activeProjectsMessage, inUseMessage, useClientActions } from './clientActions'
import { ACME } from './testData'

const ARCHIVE = `POST ${at('/contacts/12/archive')}`
const RESTORE = `POST ${at('/contacts/12/restore')}`
const DELETE = `DELETE ${at('/contacts/12')}`

/** Builds the refusal of a client with projects that are active. */
function activeProjects(names: string[]): Reply {
  return { status: 409, body: { error: 'This client has active projects.', code: 'active_projects', details: { projects: names.map((name, index) => ({ id: index + 1, name })) } } }
}

/** Builds the refusal of a client that is in use. */
function inUse(details: Record<string, unknown>): Reply {
  return { status: 409, body: { error: 'This client is in use. Archive it instead.', code: 'in_use', details } }
}

/** Three buttons, one for each action, that write down how it ended. */
function Buttons({ client }: { client: Contact }) {
  const actions = useClientActions()
  const [done, setDone] = useState('')
  return (
    <>
      {(['archive', 'restore', 'remove'] as const).map((name) => (
        <button key={name} type="button" onClick={() => void actions[name](client).then((result) => setDone(`${name}: ${result}`))}>
          {`do ${name}`}
        </button>
      ))}
      <p data-testid="done">{done}</p>
    </>
  )
}

/** Draws the buttons for a client. */
function renderButtons(routes: Record<string, Handler>, client = ACME) {
  const server = mockServer(routes)
  return { server, ...renderScreen(<Buttons client={client} />) }
}

describe('activeProjectsMessage', () => {
  /** Returns the sentence for a refusal that names these projects. */
  const say = (names: string[], count = names.length) => activeProjectsMessage(new ApiError(409, 'x', {}, { code: 'active_projects', details: { projects: names.map((name) => ({ name })) } }), { ...ACME, active_project_count: count })

  it('names up to three projects and counts more', () => {
    expect(say(['Brand guide'])).toBe('Archive Brand guide first.')
    expect(say(['Brand guide', 'Care plan'])).toBe('Archive Brand guide and Care plan first.')
    expect(say(['Brand guide', 'Care plan', 'Website refresh'])).toBe('Archive Brand guide, Care plan and Website refresh first.')
    expect(say(['a', 'b', 'c', 'd', 'e'])).toBe('Archive their 5 active projects first.')
  })

  it('takes the count of the client when the server could not name them all', () => {
    expect(say(Array.from({ length: 20 }, (_, index) => `P${index}`), 34)).toBe('Archive their 34 active projects first.')
  })

  it('keeps the server’s sentence when no project is named', () => {
    expect(say([])).toBe('x')
    expect(activeProjectsMessage(new ApiError(409, 'Has active projects.'), ACME)).toBe('Has active projects.')
  })
})

describe('inUseMessage', () => {
  /** Returns the sentence for a refusal with these counts. */
  const say = (details: Record<string, unknown>) => inUseMessage(new ApiError(409, 'In use.', {}, { code: 'in_use', details }))

  it('counts what uses the client and leaves out what does not', () => {
    expect(say({ projects: 5, time_entries: 42, invoices: 2 })).toBe('They have 5 projects, 42 time entries and 2 invoices.')
    expect(say({ projects: 1, time_entries: 1, invoices: 0 })).toBe('They have 1 project and 1 time entry.')
    expect(say({ invoices: 1 })).toBe('They have 1 invoice.')
  })

  it('keeps the server’s sentence without counts', () => {
    expect(say({})).toBe('In use.')
    expect(say({ projects: 0, time_entries: 'many' })).toBe('In use.')
  })

  it('knows the older refusal for entries in the ledger, and nothing else', () => {
    expect(inUseMessage(new ApiError(400, 'Can not delete contact. It is in use by one or more ledger entries.'))).toBe('Entries in your ledger use this client.')
    expect(inUseMessage(new ApiError(500, 'Something broke.'))).toBeNull()
    expect(inUseMessage(new Error('offline'))).toBeNull()
  })
})

describe('archive', () => {
  it('asks first, and says when it is done', async () => {
    const { server, user } = renderButtons({ [ARCHIVE]: json({ ...ACME, archived_at: '2026-12-03T12:00:00Z' }) })
    await user.click(screen.getByText('do archive'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Archive Acme Studio?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('They leave your lists. Their projects, hours and invoices stay.')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(await screen.findByText('archive: false')).toBeInTheDocument()
    expect(server.requests).toHaveLength(0)

    await user.click(screen.getByText('do archive'))
    await user.click(screen.getByRole('button', { name: 'Archive' }))
    expect(await screen.findByText('archive: true')).toBeInTheDocument()
    expect(screen.getByTestId('toast')).toHaveTextContent('Acme Studio has been archived.')
  })

  it('names the projects that are in the way', async () => {
    const { user } = renderButtons({ [ARCHIVE]: activeProjects(['Brand guide', 'Care plan', 'Website refresh']) })
    await user.click(screen.getByText('do archive'))
    await user.click(screen.getByRole('button', { name: 'Archive' }))
    expect(await screen.findByText('Acme Studio has active projects')).toBeInTheDocument()
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Archive Brand guide, Care plan and Website refresh first.')
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByText('archive: false')).toBeInTheDocument()
    expect(screen.queryByTestId('toast')).toBeNull()
  })

  it('gives any other reason as it is', async () => {
    const { user } = renderButtons({ [ARCHIVE]: fail('Something broke.', 500) })
    await user.click(screen.getByText('do archive'))
    await user.click(screen.getByRole('button', { name: 'Archive' }))
    expect(await screen.findByText('Oops!')).toBeInTheDocument()
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Something broke.')
  })
})

describe('restore', () => {
  const away = { ...ACME, archived_at: '2026-12-03T12:00:00Z' }

  it('brings a client back without asking', async () => {
    const { server, user } = renderButtons({ [RESTORE]: json(ACME) }, away)
    await user.click(screen.getByText('do restore'))
    expect(await screen.findByText('restore: true')).toBeInTheDocument()
    expect(server.calls(RESTORE)).toHaveLength(1)
    expect(screen.getByTestId('toast')).toHaveTextContent('Welcome back, Acme Studio.')
  })

  it('says why it could not', async () => {
    const { user } = renderButtons({ [RESTORE]: fail('Something broke.', 500) }, away)
    await user.click(screen.getByText('do restore'))
    expect(await screen.findByTestId('dialog-message')).toHaveTextContent('Something broke.')
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByText('restore: false')).toBeInTheDocument()
  })
})

describe('remove', () => {
  /** Presses Delete and says yes. */
  async function removeIt({ user }: Pick<ReturnType<typeof renderButtons>, 'user'>) {
    await user.click(screen.getByText('do remove'))
    await user.click(screen.getByTestId('dialog-confirm'))
  }

  it('asks in the words for a client, and does not ask the server for it again', async () => {
    const { server, user } = renderButtons({ [DELETE]: NO_CONTENT })
    await user.click(screen.getByText('do remove'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Delete Acme Studio?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('This client and the people under it will be gone for good.')
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByText('remove: true')).toBeInTheDocument()
    expect(screen.getByTestId('toast')).toHaveTextContent('Acme Studio has been deleted.')
    expect(server.requests).toHaveLength(1)
  })

  it('explains what uses a client, and archives it instead', async () => {
    const rendered = renderButtons({ [DELETE]: inUse({ projects: 5, time_entries: 42, invoices: 2 }), [ARCHIVE]: json(ACME) })
    await removeIt(rendered)
    expect(await screen.findByText('Acme Studio stays')).toBeInTheDocument()
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('They have 5 projects, 42 time entries and 2 invoices. You can archive them instead.')
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
    await rendered.user.click(screen.getByRole('button', { name: 'Archive' }))
    await waitFor(() => expect(screen.getByTestId('toast')).toHaveTextContent('Acme Studio has been archived.'))
    // The client is still there, so the page stays.
    expect(screen.getByText('remove: false')).toBeInTheDocument()
    expect(rendered.server.calls(ARCHIVE)).toHaveLength(1)
  })

  it('offers the same for a client the ledger uses, and keeps it on Cancel', async () => {
    const rendered = renderButtons({ [DELETE]: fail('Can not delete contact. It is in use by one or more ledger entries.') })
    await removeIt(rendered)
    expect(await screen.findByText('Acme Studio stays')).toBeInTheDocument()
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Entries in your ledger use this client. You can archive them instead.')
    await rendered.user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('remove: false')).toBeInTheDocument()
    expect(rendered.server.requests).toHaveLength(1)
  })

  it('shows the server’s own sentence once when it has no counts', async () => {
    const rendered = renderButtons({ [DELETE]: inUse({}) })
    await removeIt(rendered)
    expect(await screen.findByText('Acme Studio stays')).toBeInTheDocument()
    expect(screen.getByTestId('dialog-message')).toHaveTextContent(/^This client is in use\. Archive it instead\.$/)
  })

  it('offers no archive for a client that is archived already', async () => {
    const rendered = renderButtons({ [DELETE]: inUse({ invoices: 2 }) }, { ...ACME, archived_at: '2026-12-03T12:00:00Z' })
    await removeIt(rendered)
    expect(await screen.findByText('Acme Studio stays')).toBeInTheDocument()
    expect(screen.getByTestId('dialog-message')).toHaveTextContent(/^They have 2 invoices\.$/)
    expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull()
  })

  it('gives any other reason as it is', async () => {
    const rendered = renderButtons({ [DELETE]: fail('Something broke.', 500) })
    await removeIt(rendered)
    expect(await screen.findByText('Oops!')).toBeInTheDocument()
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Something broke.')
  })

  it('keeps the words of a contact that is not a client', async () => {
    const rendered = renderButtons({ [DELETE]: fail('Can not delete contact. It is in use by one or more ledger entries.') }, makeContact())
    await rendered.user.click(screen.getByText('do remove'))
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('This contact will be gone for good.')
    await rendered.user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByText('Bluebird Coffee is in use')).toBeInTheDocument()
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Move its entries to another contact first.')
  })
})
