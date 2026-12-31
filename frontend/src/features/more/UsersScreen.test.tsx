//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Me, User } from '../../api/types'
import { renderScreen, TEST_ME } from '../../test/render'
import { fail, json, mockServer, NO_CONTENT, type Handler } from '../../test/server'
import { at, JANE, ME_MEMBER, meRoute, PAT_INVITE, SAM } from './testData'
import { canRemove, UsersScreen } from './UsersScreen'

const USERS = `GET ${at('/users')}`
const INVITES = `GET ${at('/users/invite')}`
const KIM: User = { id: 9, first_name: 'Kim', last_name: 'Novak', email: 'kim@example.com' }

/** Draws the users screen once the people have loaded. */
async function renderUsers(me: Me = TEST_ME, routes: Record<string, Handler> = {}) {
  const server = mockServer({ ...meRoute(me), [USERS]: json([JANE, SAM, KIM]), [INVITES]: json([PAT_INVITE]), ...routes })
  const rendered = renderScreen(<UsersScreen />, { route: '/settings/users' })
  await screen.findByTestId('user-7')
  return { server, ...rendered }
}

describe('canRemove', () => {
  it('never offers the owner or the reader, and nobody before both are known', () => {
    expect(canRemove(SAM, 7, 7)).toBe(true)
    expect(canRemove(JANE, 7, 7)).toBe(false)
    expect(canRemove(JANE, 8, 7)).toBe(false)
    expect(canRemove(SAM, 8, 7)).toBe(false)
    expect(canRemove(SAM, undefined, 7)).toBe(false)
    expect(canRemove(SAM, 7, undefined)).toBe(false)
  })
})

describe('UsersScreen', () => {
  it('lists the people with who they are, and the open invites', async () => {
    await renderUsers()
    const jane = screen.getByTestId('user-7')
    expect(jane).toHaveTextContent('Jane Baker (you)')
    expect(jane).toHaveTextContent('jane@example.com')
    expect(jane).toHaveTextContent('Owner')
    expect(jane).toHaveTextContent('Last here Dec 22')
    const sam = screen.getByTestId('user-8')
    expect(sam).toHaveTextContent('Sam Ortiz')
    expect(sam).not.toHaveTextContent('Owner')
    expect(sam).not.toHaveTextContent('(you)')
    expect(screen.getByTestId('user-9')).not.toHaveTextContent('Last here')

    const invite = screen.getByTestId('invite-5')
    expect(invite).toHaveTextContent('Pat Lee')
    expect(invite).toHaveTextContent('pat@example.com')
    expect(invite).toHaveTextContent('Pending')
    expect(invite).toHaveTextContent(/Sent Dec 27(, 2026)?, open until Jan 3/)
    expect(screen.getByTestId('invite')).toHaveAttribute('href', '/settings/users/add')
  })

  it('offers Remove for everyone but the owner and the reader', async () => {
    await renderUsers()
    expect(screen.queryByTestId('remove-user-7')).not.toBeInTheDocument()
    expect(screen.getByTestId('remove-user-8')).toBeInTheDocument()
    expect(screen.getByTestId('remove-user-9')).toBeInTheDocument()
  })

  it('as a member, offers Remove for neither the owner nor themselves', async () => {
    await renderUsers(ME_MEMBER)
    expect(screen.getByTestId('user-8')).toHaveTextContent('Owner')
    expect(screen.getByTestId('user-7')).toHaveTextContent('Jane Baker (you)')
    expect(screen.queryByTestId('remove-user-7')).not.toBeInTheDocument()
    expect(screen.queryByTestId('remove-user-8')).not.toBeInTheDocument()
    expect(screen.getByTestId('remove-user-9')).toBeInTheDocument()
  })

  it('removes a person only after a yes, then loads the list again', async () => {
    const { server, user } = await renderUsers(TEST_ME, { [`DELETE ${at('/users/8')}`]: NO_CONTENT })
    await user.click(screen.getByTestId('remove-user-8'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Remove Sam Ortiz?')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(server.calls(`DELETE ${at('/users/8')}`)).toHaveLength(0)

    server.on({ [USERS]: json([JANE, KIM]) })
    await user.click(screen.getByTestId('remove-user-8'))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByTestId('toast')).toHaveTextContent('Sam Ortiz has been removed.')
    expect(server.calls(`DELETE ${at('/users/8')}`)).toHaveLength(1)
    await waitFor(() => expect(screen.queryByTestId('user-8')).not.toBeInTheDocument())
  })

  it('explains a removal the server refuses and keeps the person', async () => {
    const { user } = await renderUsers(TEST_ME, { [`DELETE ${at('/users/8')}`]: fail('Only the owner can remove people.') })
    await user.click(screen.getByTestId('remove-user-8'))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByText('Only the owner can remove people.')).toBeInTheDocument()
    expect(screen.getByTestId('user-8')).toBeInTheDocument()
  })

  it('cancels an invite only after a yes', async () => {
    const { server, user } = await renderUsers(TEST_ME, { [`DELETE ${at('/user-invite/5')}`]: NO_CONTENT })
    await user.click(screen.getByTestId('cancel-invite-5'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Cancel this invite?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('pat@example.com')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(server.calls(`DELETE ${at('/user-invite/5')}`)).toHaveLength(0)

    server.on({ [INVITES]: json([]) })
    await user.click(screen.getByTestId('cancel-invite-5'))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByTestId('toast')).toHaveTextContent('The invite has been cancelled.')
    expect(server.calls(`DELETE ${at('/user-invite/5')}`)).toHaveLength(1)
    await waitFor(() => expect(screen.queryByTestId('invite-5')).not.toBeInTheDocument())
    expect(screen.queryByText('Invited')).not.toBeInTheDocument()
  })

  it('explains an invite the server will not cancel', async () => {
    const { user } = await renderUsers(TEST_ME, { [`DELETE ${at('/user-invite/5')}`]: fail('Invite not found.', 404) })
    await user.click(screen.getByTestId('cancel-invite-5'))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByText('Invite not found.')).toBeInTheDocument()
    expect(screen.getByTestId('invite-5')).toBeInTheDocument()
  })

  it('names an invited person by email when no name was given', async () => {
    await renderUsers(TEST_ME, { [INVITES]: json([{ ...PAT_INVITE, first_name: '', last_name: '' }]) })
    expect(within(screen.getByTestId('invite-5')).getAllByText('pat@example.com').length).toBeGreaterThan(0)
  })

  it('says so when the reader is alone and nobody is invited', async () => {
    await renderUsers(TEST_ME, { [USERS]: json([JANE]), [INVITES]: json([]) })
    expect(screen.getByText('Just you so far')).toBeInTheDocument()
    expect(screen.queryByText('Invited')).not.toBeInTheDocument()
  })

  it('offers a retry when the people do not load', async () => {
    const server = mockServer({ ...meRoute(), [USERS]: fail('The people are away.', 500), [INVITES]: json([]) })
    const { user } = renderScreen(<UsersScreen />, { route: '/settings/users' })
    expect(screen.getByText('Loading the people…')).toBeInTheDocument()
    expect(await screen.findByText('The people are away.')).toBeInTheDocument()
    server.on({ [USERS]: json([JANE]) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('user-7')).toBeInTheDocument()
  })

  it('offers a retry when the invites do not load', async () => {
    const server = mockServer({ ...meRoute(), [USERS]: json([JANE]), [INVITES]: fail('No invites today.', 500) })
    const { user } = renderScreen(<UsersScreen />, { route: '/settings/users' })
    expect(await screen.findByText('No invites today.')).toBeInTheDocument()
    server.on({ [INVITES]: json([PAT_INVITE]) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('invite-5')).toBeInTheDocument()
  })
})
