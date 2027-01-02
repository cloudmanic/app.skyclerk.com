//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { memberFixture } from '../../api/testing'
import type { Me } from '../../api/types'
import { renderScreen, TEST_ACCOUNT, TEST_ME } from '../../test/render'
import { fail, json, mockServer, type Handler } from '../../test/server'
import { InvoicesScreen } from './InvoicesScreen'

const MEMBERS = 'GET /api/v3/1/members'

/** The test person in a business that belongs to Sam. */
const GUEST: Me = { ...TEST_ME, accounts: [{ ...TEST_ACCOUNT, owner_id: 8 }] }

/** The owner of that business, as the list of people has him. */
const SAM = memberFixture({ id: 11, user_id: 8, name: 'Sam Ortiz', role: 'owner', is_me: false })

/** Draws the screen for a person. */
function renderInvoices(me: Me, members?: Handler) {
  const server = mockServer({ 'GET /oauth/me': json(me), ...(members ? { [MEMBERS]: members } : {}) })
  return { server, ...renderScreen(<InvoicesScreen />, { route: '/invoices' }) }
}

describe('InvoicesScreen', () => {
  it('has its headline and the empty state for the owner, and asks the server for nothing of its own', async () => {
    const { server } = renderInvoices(TEST_ME)
    expect(document.title).toBe('Skyclerk | Invoices')
    expect(screen.getByRole('heading', { level: 1, name: 'Invoices' })).toHaveTextContent('Send it. Get paid.')
    expect(await screen.findByRole('heading', { level: 2 })).toHaveTextContent('No invoices yet')
    expect(screen.getByText('The invoices you send will show up here, with what is paid and what is still owed.')).toBeInTheDocument()
    expect(server.requests.map((request) => request.path)).toEqual(['/oauth/me'])
  })

  it('goes back to More, only where there is no sidebar', () => {
    renderInvoices(TEST_ME)
    expect(screen.getByTestId('back')).toHaveAttribute('href', '/more')
    expect(screen.getByTestId('back')).toHaveClass('lg:hidden')
  })

  it.each([
    ['an admin', 'admin', 'No invoices yet'],
    ['a member', 'member', 'For the owner and admins'],
  ] as const)('shows %s neither of the two states until the role is known', async (_who, role, title) => {
    let answer: (reply: ReturnType<typeof json>) => void = () => {}
    const { server } = renderInvoices(GUEST, () => new Promise((resolve) => (answer = resolve)))
    await waitFor(() => expect(server.calls(MEMBERS)).toHaveLength(1))
    expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull()
    await act(async () => answer(json([SAM, memberFixture({ role })])))
    expect(await screen.findByRole('heading', { level: 2 })).toHaveTextContent(title)
    expect(screen.queryByRole('status', { name: 'Loading…' })).toBeNull()
  })

  it('is closed to a member and names the owner to ask', async () => {
    renderInvoices(GUEST, json([memberFixture({ id: 13, user_id: 9, name: 'Ada Admin', role: 'admin', is_me: false }), memberFixture(), SAM]))
    expect(await screen.findByText('For the owner and admins')).toBeInTheDocument()
    expect(screen.getByText('Ask Sam Ortiz if you need to see an invoice.')).toBeInTheDocument()
    expect(screen.queryByText('No invoices yet')).toBeNull()
  })

  it('shows a failure when the role could not be loaded, and the screen after a retry', async () => {
    const { user, server } = renderInvoices(GUEST, fail('The server is being updated.', 503))
    expect(await screen.findByRole('alert')).toHaveTextContent('We could not load your invoices. Please try again.')
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull()
    server.on({ [MEMBERS]: json([SAM, memberFixture({ role: 'admin' })]) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('No invoices yet')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
