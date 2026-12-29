//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { fail, mockServer, NO_CONTENT, type Reply } from '../../test/server'
import { ResetPasswordScreen } from './ResetPasswordScreen'

/** Draws the screen as the emailed link opens it. */
function renderReset(route = '/reset-password?hash=Ab3-code', signedIn = false) {
  return renderScreen(<ResetPasswordScreen />, { route, signedIn })
}

/** Types a password and its repeat. */
async function typePasswords(user: ReturnType<typeof renderReset>['user'], password: string, confirm: string = password) {
  if (password) await user.type(screen.getByLabelText('Password'), password)
  if (confirm) await user.type(screen.getByLabelText('Confirm password'), confirm)
}

describe('ResetPasswordScreen', () => {
  it('shows the headline, both fields and the way back', () => {
    renderReset()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Choose a new password.')
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password')
    expect(screen.getByLabelText('Confirm password')).toHaveAttribute('type', 'password')
    expect(screen.getByLabelText('Password')).not.toBe(screen.getByLabelText('Confirm password'))
    expect(screen.getByTestId('back')).toHaveAttribute('href', '/login')
    expect(document.title).toBe('Skyclerk | Reset password')
  })

  it('asks for a password before it calls the server', async () => {
    const server = mockServer()
    const { user } = renderReset()
    await user.click(screen.getByTestId('reset-submit'))
    expect(screen.getByRole('alert')).toHaveTextContent('Please choose a password.')
    expect(server.requests).toHaveLength(0)
  })

  it('refuses a password shorter than the server allows', async () => {
    const server = mockServer()
    const { user } = renderReset()
    await typePasswords(user, '12345')
    await user.click(screen.getByTestId('reset-submit'))
    expect(screen.getByRole('alert')).toHaveTextContent('Your password needs at least 6 characters.')
    expect(server.requests).toHaveLength(0)
  })

  it('refuses passwords that do not match, and clears the message once they do', async () => {
    const server = mockServer()
    const { user } = renderReset()
    await typePasswords(user, 'secret-1', 'secret-2')
    await user.click(screen.getByTestId('reset-submit'))
    expect(screen.getByRole('alert')).toHaveTextContent('Your passwords did not match each other.')
    expect(server.requests).toHaveLength(0)

    await user.clear(screen.getByLabelText('Confirm password'))
    await user.type(screen.getByLabelText('Confirm password'), 'secret-1')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('resets the password and goes to sign-in with a note', async () => {
    const server = mockServer({ 'POST /reset-password': NO_CONTENT })
    const { user, location } = renderReset()
    await typePasswords(user, 'new-secret')
    await user.click(screen.getByTestId('reset-submit'))

    await waitFor(() => expect(location()).toBe('/login?success=Your%20password%20was%20successfully%20reset.'))
    expect(server.calls('POST /reset-password')[0].body).toEqual({ hash: 'Ab3-code', password: 'new-secret' })
  })

  it('resets when Enter is pressed in the second field', async () => {
    const server = mockServer({ 'POST /reset-password': NO_CONTENT })
    const { user, location } = renderReset()
    await typePasswords(user, 'new-secret', 'new-secret{Enter}')
    await waitFor(() => expect(location()).toContain('/login?success='))
    expect(server.calls('POST /reset-password')).toHaveLength(1)
  })

  it('tells someone who is signed in that it worked, since the sign-in screen will not', async () => {
    mockServer({ 'POST /reset-password': NO_CONTENT })
    const { user, location } = renderReset('/reset-password?hash=Ab3-code', true)
    await typePasswords(user, 'new-secret')
    await user.click(screen.getByTestId('reset-submit'))
    expect(await screen.findByText('Your password was successfully reset.')).toBeInTheDocument()
    await waitFor(() => expect(location()).toContain('/login?success='))
  })

  it('shows what the server said about a used link and offers a new email', async () => {
    mockServer({ 'POST /reset-password': fail('Sorry, It seems your reset token has expired.') })
    const { user, location } = renderReset()
    await typePasswords(user, 'new-secret')
    await user.click(screen.getByTestId('reset-submit'))

    expect(await screen.findByRole('alert')).toHaveTextContent('Sorry, It seems your reset token has expired.')
    expect(screen.getByTestId('reset-refused')).toHaveTextContent('A reset link works once.')
    expect(screen.getByTestId('reset-new-link')).toHaveAttribute('href', '/forgot-password')
    expect(screen.getByTestId('reset-submit')).toBeEnabled()
    expect(location()).toBe('/reset-password?hash=Ab3-code')
  })

  it('does not blame the link when the server could not be reached', async () => {
    mockServer({
      'POST /reset-password': () => {
        throw new TypeError('Failed to fetch')
      },
    })
    const { user } = renderReset()
    await typePasswords(user, 'new-secret')
    await user.click(screen.getByTestId('reset-submit'))
    expect(await screen.findByRole('alert')).toHaveTextContent('We could not reach Skyclerk.')
    expect(screen.queryByTestId('reset-refused')).not.toBeInTheDocument()
  })

  it('shows it is working and ignores a second send while it waits', async () => {
    let answer: (reply: Reply) => void = () => {}
    const server = mockServer({ 'POST /reset-password': () => new Promise<Reply>((resolve) => (answer = resolve)) })
    const { user, location } = renderReset()
    await typePasswords(user, 'new-secret')
    await user.click(screen.getByTestId('reset-submit'))
    await waitFor(() => expect(screen.getByTestId('reset-submit')).toBeDisabled())
    await user.type(screen.getByLabelText('Confirm password'), '{Enter}')
    expect(server.calls('POST /reset-password')).toHaveLength(1)
    answer(NO_CONTENT)
    await waitFor(() => expect(location()).toContain('/login'))
  })

  it.each(['/reset-password', '/reset-password?hash=', '/reset-password?hash=%20'])('explains a link without its code and offers a new email (%s)', async (route) => {
    const server = mockServer()
    renderReset(route)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('This link is not complete.')
    expect(screen.getByTestId('reset-no-hash')).toHaveTextContent('We could not read the reset code in this link.')
    expect(screen.getByTestId('reset-new-link')).toHaveAttribute('href', '/forgot-password')
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
    expect(server.requests).toHaveLength(0)
  })
})
