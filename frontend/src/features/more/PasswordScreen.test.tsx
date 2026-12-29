//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { getSession } from '../../lib/session'
import { renderScreen } from '../../test/render'
import { fail, mockServer, NO_CONTENT, type Handler } from '../../test/server'
import { PasswordScreen } from './PasswordScreen'
import { at } from './testData'

const CHANGE = `POST ${at('/me/change-password')}`

/** Draws the password screen. It asks the server nothing until it is sent. */
function renderPassword(routes: Record<string, Handler> = {}) {
  const server = mockServer(routes)
  return { server, ...renderScreen(<PasswordScreen />, { route: '/settings/password' }) }
}

/** Types the three passwords. An empty one is left alone. */
async function fill(user: UserEvent, current: string, next: string, confirm: string) {
  if (current) await user.type(screen.getByLabelText('Current password'), current)
  if (next) await user.type(screen.getByLabelText('New password'), next)
  if (confirm) await user.type(screen.getByLabelText('New password again'), confirm)
}

describe('PasswordScreen', () => {
  it('shows three hidden fields and the rule', () => {
    renderPassword()
    for (const label of ['Current password', 'New password', 'New password again']) {
      expect(screen.getByLabelText(label)).toHaveAttribute('type', 'password')
    }
    expect(screen.getByText('At least 6 characters. You stay signed in on this device.')).toBeInTheDocument()
  })

  it('changes the password, keeps the sign-in and goes back with a toast', async () => {
    const { server, user, location } = renderPassword({ [CHANGE]: NO_CONTENT })
    await fill(user, 'old-pass-1', 'new-pass-2', 'new-pass-2')
    await user.click(screen.getByTestId('password-save'))
    await waitFor(() => expect(location()).toBe('/more'))
    expect(server.calls(CHANGE)[0].body).toEqual({ current: 'old-pass-1', password: 'new-pass-2', confirm: 'new-pass-2' })
    expect(screen.getByTestId('toast')).toHaveTextContent('Your password was successfully updated.')
    expect(getSession().token).toBe('test-token')
  })

  it('asks for every field', async () => {
    const { server, user } = renderPassword()
    await user.click(screen.getByTestId('password-save'))
    expect(screen.getAllByText('Please fill out all fields.')).toHaveLength(3)
    expect(server.requests).toHaveLength(0)
  })

  it('refuses a short password and two that differ', async () => {
    const { server, user } = renderPassword()
    await fill(user, 'old-pass-1', 'abc', 'abd')
    await user.click(screen.getByTestId('password-save'))
    expect(screen.getByText('Please use at least 6 characters.')).toBeInTheDocument()
    expect(screen.getByText('Passwords did not match.')).toBeInTheDocument()
    expect(server.requests).toHaveLength(0)

    await user.type(screen.getByLabelText('New password'), 'def')
    expect(screen.queryByText('Please use at least 6 characters.')).not.toBeInTheDocument()
  })

  it('puts a wrong current password under that field', async () => {
    const { user, location } = renderPassword({ [CHANGE]: fail('Unable to verify your current password.') })
    await fill(user, 'wrong-pass', 'new-pass-2', 'new-pass-2')
    await user.click(screen.getByTestId('password-save'))
    expect(await screen.findByText('Unable to verify your current password.')).toBeInTheDocument()
    expect(screen.queryByTestId('form-error')).not.toBeInTheDocument()
    expect(location()).toBe('/settings/password')
    expect(screen.getByTestId('password-save')).toBeEnabled()
  })

  it('puts the server’s other refusals where they belong', async () => {
    const { server, user } = renderPassword({ [CHANGE]: fail('Please enter a password at least 6 chars long.') })
    await fill(user, 'old-pass-1', 'new-pass-2', 'new-pass-2')
    await user.click(screen.getByTestId('password-save'))
    expect(await screen.findByText('Please enter a password at least 6 chars long.')).toBeInTheDocument()
    expect(screen.queryByTestId('form-error')).not.toBeInTheDocument()

    server.on({ [CHANGE]: fail('Something broke.', 500) })
    await user.click(screen.getByTestId('password-save'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('Something broke.')
  })
})
