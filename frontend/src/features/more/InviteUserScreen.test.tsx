//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { fail, failFields, json, mockServer, NO_CONTENT, type Handler } from '../../test/server'
import { InviteUserScreen } from './InviteUserScreen'
import { at, JANE, JANE_MEMBER, ME_MEMBER, meRoute, PAT_INVITE, SAM_OWNS } from './testData'
import { UsersScreen } from './UsersScreen'

const INVITE = `POST ${at('/users/invite')}`

/** Draws the invite form, once the role of the person is known. */
async function renderInvite(routes: Record<string, Handler> = {}) {
  const server = mockServer({ ...meRoute(), ...routes })
  const rendered = renderScreen(<InviteUserScreen />, { route: '/settings/users/add' })
  await screen.findByTestId('invite-send')
  return { server, ...rendered }
}

/** Types a person into the form. */
async function fill(user: UserEvent, email = 'pat@example.com') {
  await user.type(screen.getByLabelText('First name'), 'Pat')
  await user.type(screen.getByLabelText('Last name'), 'Lee')
  await user.type(screen.getByLabelText('Email'), email)
}

describe('InviteUserScreen', () => {
  it('says what an invite does', async () => {
    await renderInvite()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Invite someone')
    expect(screen.getByText('We email them a link to join. Someone who already uses Skyclerk joins right away.')).toBeInTheDocument()
    expect(screen.queryByText(/every entry/)).not.toBeInTheDocument()
  })

  it('starts on Member, which gives the least access, and sends the chosen role', async () => {
    const { server, user, location } = await renderInvite({ [INVITE]: NO_CONTENT })
    expect(screen.getByRole('radio', { name: 'Member' })).toBeChecked()
    expect(screen.getByText('Some screens are not ready for members yet.')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Admin' }))
    await fill(user)
    await user.click(screen.getByTestId('invite-send'))
    await waitFor(() => expect(location()).toBe('/settings/users'))
    expect(server.calls(INVITE)[0].body).toMatchObject({ role: 'admin' })
  })

  it('goes back to the team, and not to the screen of somebody who works alone', async () => {
    const LISTS = { [`GET ${at('/members')}`]: json([JANE_MEMBER]), [`GET ${at('/users/invite')}`]: json([]), [`GET ${at('/users')}`]: json([JANE]) }
    const server = mockServer({ ...meRoute(), ...LISTS, [INVITE]: NO_CONTENT })
    const { user, location } = renderScreen(<UsersScreen />, { route: '/settings/users', routes: [{ path: '/settings/users/add', element: <InviteUserScreen /> }] })
    await user.click(await screen.findByTestId('invite'))
    await fill(user)
    server.on({ [`GET ${at('/users/invite')}`]: json([PAT_INVITE]) })
    await user.click(screen.getByTestId('invite-send'))
    await waitFor(() => expect(location()).toBe('/settings/users'))
    expect(screen.queryByText('Just you, for now.')).not.toBeInTheDocument()
    expect(await screen.findByTestId('invite-5')).toHaveTextContent('Member')
  })

  it('goes back without waiting for the lists', async () => {
    const LISTS = { [`GET ${at('/members')}`]: json([JANE_MEMBER]), [`GET ${at('/users/invite')}`]: json([]), [`GET ${at('/users')}`]: json([JANE]) }
    const server = mockServer({ ...meRoute(), ...LISTS, [INVITE]: NO_CONTENT })
    const { user, location } = renderScreen(<UsersScreen />, { route: '/settings/users', routes: [{ path: '/settings/users/add', element: <InviteUserScreen /> }] })
    await user.click(await screen.findByTestId('invite'))
    await fill(user)
    server.on({ [`GET ${at('/members')}`]: () => new Promise(() => {}), [`GET ${at('/users/invite')}`]: () => new Promise(() => {}) })
    await user.click(screen.getByTestId('invite-send'))
    await waitFor(() => expect(location()).toBe('/settings/users'))
    expect(await screen.findByText('Getting everyone…')).toBeInTheDocument()
  })

  it('is closed to a member', async () => {
    const server = mockServer({ ...meRoute(ME_MEMBER), [`GET ${at('/members')}`]: json(SAM_OWNS) })
    renderScreen(<InviteUserScreen />, { route: '/settings/users/add' })
    expect(await screen.findByText('For the owner and admins')).toBeInTheDocument()
    expect(screen.queryByTestId('invite-send')).not.toBeInTheDocument()
    expect(server.requests.every((request) => !request.path.includes('/users'))).toBe(true)
  })

  it('sends the invite with its message and returns to the list with a toast', async () => {
    const { server, user, location } = await renderInvite({ [INVITE]: NO_CONTENT })
    await fill(user, ' pat@example.com ')
    await user.type(screen.getByLabelText('Message'), 'Join our books!')
    await user.click(screen.getByTestId('invite-send'))
    await waitFor(() => expect(location()).toBe('/settings/users'))
    expect(server.calls(INVITE)[0].body).toEqual({ first_name: 'Pat', last_name: 'Lee', email: 'pat@example.com', role: 'member', message: 'Join our books!' })
    expect(screen.getByTestId('toast')).toHaveTextContent('The invite is on its way to Pat.')
  })

  it('sends an empty message when none is written', async () => {
    const { server, user, location } = await renderInvite({ [INVITE]: NO_CONTENT })
    await fill(user)
    await user.click(screen.getByTestId('invite-send'))
    await waitFor(() => expect(location()).toBe('/settings/users'))
    expect(server.calls(INVITE)[0].body).toMatchObject({ message: '' })
  })

  it('marks every empty field and a bad email without asking the server', async () => {
    const { server, user } = await renderInvite()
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
    const { user, location } = await renderInvite({ [INVITE]: fail('User is already part of this account.') })
    await fill(user)
    await user.click(screen.getByTestId('invite-send'))
    expect(await screen.findByText('User is already part of this account.')).toBeInTheDocument()
    expect(screen.queryByTestId('form-error')).not.toBeInTheDocument()
    expect(location()).toBe('/settings/users/add')
    expect(screen.getByTestId('invite-send')).toBeEnabled()
  })

  it('puts a refusal about a name under that name, and anything else under the form', async () => {
    const { server, user } = await renderInvite({ [INVITE]: fail('Last name field is required.') })
    await fill(user)
    await user.click(screen.getByTestId('invite-send'))
    expect(await screen.findByText('Last name field is required.')).toBeInTheDocument()

    server.on({ [INVITE]: fail('Something broke.', 500) })
    await user.click(screen.getByTestId('invite-send'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('Something broke.')
  })

  it('puts a refusal about the role under the roles, in both ways the server can say it', async () => {
    const { server, user } = await renderInvite({ [INVITE]: fail('The role must be admin or member.') })
    await fill(user)
    await user.click(screen.getByTestId('invite-send'))
    expect(await screen.findByText('The role must be admin or member.')).toBeInTheDocument()
    expect(screen.queryByTestId('form-error')).not.toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Admin' }))
    expect(screen.queryByText('The role must be admin or member.')).not.toBeInTheDocument()

    server.on({ [INVITE]: failFields({ role: 'Pick another one.' }) })
    await user.click(screen.getByTestId('invite-send'))
    expect(await screen.findByText('Pick another one.')).toBeInTheDocument()
    expect(screen.queryByTestId('form-error')).not.toBeInTheDocument()
  })
})
