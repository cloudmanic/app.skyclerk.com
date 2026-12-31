//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { getSession } from '../../lib/session'
import { renderScreen, TEST_ME } from '../../test/render'
import { fail, json, mockServer, NO_CONTENT, type Handler } from '../../test/server'
import { ProfileScreen } from './ProfileScreen'
import { at, meRoute } from './testData'

const PUT_ME = `PUT ${at('/me')}`

/** Draws the profile screen with the test person loaded. */
async function renderProfile(routes: Record<string, Handler> = {}) {
  const server = mockServer({ ...meRoute(), ...routes })
  const rendered = renderScreen(<ProfileScreen />, { route: '/settings/profile' })
  await screen.findByLabelText('First name')
  return { server, ...rendered }
}

describe('ProfileScreen', () => {
  it('waits for the person, then starts with what is saved', async () => {
    mockServer(meRoute())
    renderScreen(<ProfileScreen />, { route: '/settings/profile' })
    expect(screen.getByText('Loading your profile…')).toBeInTheDocument()
    expect(await screen.findByLabelText('First name')).toHaveValue('Jane')
    expect(screen.getByLabelText('Last name')).toHaveValue('Baker')
    expect(screen.getByLabelText('Email')).toHaveValue('jane@example.com')
    expect(screen.getByText('You sign in with this email address.')).toBeInTheDocument()
  })

  it('saves the trimmed values, loads the person again and goes back with a toast', async () => {
    const { server, user, location } = await renderProfile({ [PUT_ME]: NO_CONTENT })
    await user.clear(screen.getByLabelText('First name'))
    await user.type(screen.getByLabelText('First name'), ' Janet ')
    await user.clear(screen.getByLabelText('Email'))
    await user.type(screen.getByLabelText('Email'), 'janet@example.com')
    server.on({ 'GET /oauth/me': json({ ...TEST_ME, first_name: 'Janet', email: 'janet@example.com' }) })
    await user.click(screen.getByTestId('profile-save'))

    await waitFor(() => expect(location()).toBe('/more'))
    expect(server.calls(PUT_ME)[0].body).toEqual({ first_name: 'Janet', last_name: 'Baker', email: 'janet@example.com' })
    expect(server.calls('GET /oauth/me')).toHaveLength(2)
    expect(screen.getByTestId('toast')).toHaveTextContent('Your profile has been updated.')
    expect(getSession().email).toBe('janet@example.com')
  })

  it('saves when Enter is pressed in a field', async () => {
    const { server, user, location } = await renderProfile({ [PUT_ME]: NO_CONTENT })
    await user.type(screen.getByLabelText('Last name'), 'y{Enter}')
    await waitFor(() => expect(location()).toBe('/more'))
    expect(server.calls(PUT_ME)[0].body).toMatchObject({ last_name: 'Bakery' })
  })

  it('marks every empty field and a bad email without asking the server', async () => {
    const { server, user } = await renderProfile()
    await user.clear(screen.getByLabelText('First name'))
    await user.clear(screen.getByLabelText('Last name'))
    await user.clear(screen.getByLabelText('Email'))
    await user.click(screen.getByTestId('profile-save'))
    expect(screen.getByText('First name field is required.')).toBeInTheDocument()
    expect(screen.getByText('Last name field is required.')).toBeInTheDocument()
    expect(screen.getByText('Email field is required.')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Email'), 'not-an-email')
    expect(screen.queryByText('Email field is required.')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('profile-save'))
    expect(screen.getByText('Email address is not a valid format.')).toBeInTheDocument()
    expect(server.calls(PUT_ME)).toHaveLength(0)
  })

  it('puts the server’s word about the email under the email', async () => {
    const { user, location } = await renderProfile({ [PUT_ME]: fail('Email address is already in use.') })
    await user.click(screen.getByTestId('profile-save'))
    expect(await screen.findByText('Email address is already in use.')).toBeInTheDocument()
    expect(screen.queryByTestId('form-error')).not.toBeInTheDocument()
    expect(location()).toBe('/settings/profile')
    expect(screen.getByTestId('profile-save')).toBeEnabled()
  })

  it('puts any other refusal under the form', async () => {
    const { user } = await renderProfile({ [PUT_ME]: fail('Something broke.', 500) })
    await user.click(screen.getByTestId('profile-save'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('Something broke.')
  })
})
