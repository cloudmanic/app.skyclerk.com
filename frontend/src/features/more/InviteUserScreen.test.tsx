//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { fail, mockServer, NO_CONTENT, type Handler } from '../../test/server'
import { InviteUserScreen } from './InviteUserScreen'
import { at, meRoute } from './testData'

const INVITE = `POST ${at('/users/invite')}`

/** Draws the invite form. */
function renderInvite(routes: Record<string, Handler> = {}) {
  const server = mockServer({ ...meRoute(), ...routes })
  return { server, ...renderScreen(<InviteUserScreen />, { route: '/settings/users/add' }) }
}

/** Types a person into the form. */
async function fill(user: UserEvent, email = 'pat@example.com') {
  await user.type(screen.getByLabelText('First name'), 'Pat')
  await user.type(screen.getByLabelText('Last name'), 'Lee')
  await user.type(screen.getByLabelText('Email'), email)
}

describe('InviteUserScreen', () => {
  it('says what an invite does, naming the account', async () => {
    renderInvite()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Invite someone')
    expect(await screen.findByText(/They can see and change every entry of Hilltop Bakery\./)).toBeInTheDocument()
    expect(screen.getByText(/Someone who already uses Skyclerk joins right away\./)).toBeInTheDocument()
  })

  it('sends the invite with its message and returns to the list with a toast', async () => {
    const { server, user, location } = renderInvite({ [INVITE]: NO_CONTENT })
    await fill(user, ' pat@example.com ')
    await user.type(screen.getByLabelText('Message'), 'Join our books!')
    await user.click(screen.getByTestId('invite-send'))
    await waitFor(() => expect(location()).toBe('/settings/users'))
    expect(server.calls(INVITE)[0].body).toEqual({ first_name: 'Pat', last_name: 'Lee', email: 'pat@example.com', message: 'Join our books!' })
    expect(screen.getByTestId('toast')).toHaveTextContent('User successfully invited!')
  })

  it('sends an empty message when none is written', async () => {
    const { server, user, location } = renderInvite({ [INVITE]: NO_CONTENT })
    await fill(user)
    await user.click(screen.getByTestId('invite-send'))
    await waitFor(() => expect(location()).toBe('/settings/users'))
    expect(server.calls(INVITE)[0].body).toMatchObject({ message: '' })
  })

  it('marks every empty field and a bad email without asking the server', async () => {
    const { server, user } = renderInvite()
    await user.click(screen.getByTestId('invite-send'))
    expect(screen.getByText('First name field is required.')).toBeInTheDocument()
    expect(screen.getByText('Last name field is required.')).toBeInTheDocument()
    expect(screen.getByText('Email field is required.')).toBeInTheDocument()

    await fill(user, 'pat@nowhere')
    expect(screen.queryByText('First name field is required.')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('invite-send'))
    expect(screen.getByText('Email address is not valid.')).toBeInTheDocument()
    expect(server.calls(INVITE)).toHaveLength(0)
  })

  it('puts the server’s word about the person under the email', async () => {
    const { user, location } = renderInvite({ [INVITE]: fail('User is already part of this account.') })
    await fill(user)
    await user.click(screen.getByTestId('invite-send'))
    expect(await screen.findByText('User is already part of this account.')).toBeInTheDocument()
    expect(screen.queryByTestId('form-error')).not.toBeInTheDocument()
    expect(location()).toBe('/settings/users/add')
    expect(screen.getByTestId('invite-send')).toBeEnabled()
  })

  it('puts a refusal about a name under that name, and anything else under the form', async () => {
    const { server, user } = renderInvite({ [INVITE]: fail('Last name field is required.') })
    await fill(user)
    await user.click(screen.getByTestId('invite-send'))
    expect(await screen.findByText('Last name field is required.')).toBeInTheDocument()

    server.on({ [INVITE]: fail('Something broke.', 500) })
    await user.click(screen.getByTestId('invite-send'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('Something broke.')
  })
})
