//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { signIn, signOut } from '../../lib/session'
import { renderScreen } from '../../test/render'
import { fail, mockServer, NO_CONTENT, type Reply } from '../../test/server'
import { ForgotPasswordScreen } from './ForgotPasswordScreen'

/** Draws the screen signed out. */
function renderForgot() {
  return renderScreen(<ForgotPasswordScreen />, { route: '/forgot-password', signedIn: false })
}

describe('ForgotPasswordScreen', () => {
  it('shows the headline, the field and the way back', () => {
    renderForgot()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('It happens.')
    expect(screen.getByLabelText('Email')).toHaveAttribute('type', 'email')
    expect(screen.getByTestId('forgot-submit')).toHaveTextContent('Email me a link')
    expect(screen.getByTestId('back')).toHaveAttribute('href', '/login')
    expect(document.title).toBe('Skyclerk | Forgot password')
  })

  it('asks for an email before it calls the server', async () => {
    const server = mockServer()
    const { user } = renderForgot()
    await user.click(screen.getByTestId('forgot-submit'))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your email address.')
    expect(server.requests).toHaveLength(0)
  })

  it('sends the email and says where to look, without leaving the page', async () => {
    const server = mockServer({ 'POST /forgot-password': NO_CONTENT })
    const { user, location } = renderForgot()
    await user.type(screen.getByLabelText('Email'), ' jane@example.com ')
    await user.click(screen.getByTestId('forgot-submit'))

    const sent = await screen.findByTestId('forgot-sent')
    expect(sent).toHaveTextContent('Please check your email for further instructions.')
    expect(sent).toHaveTextContent('The link went to jane@example.com.')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Check your email.')
    expect(screen.getByTestId('forgot-done')).toHaveAttribute('href', '/login')
    expect(server.calls('POST /forgot-password')[0].body).toEqual({ email: 'jane@example.com' })
    expect(location()).toBe('/forgot-password')
  })

  it('sends when Enter is pressed in the field', async () => {
    const server = mockServer({ 'POST /forgot-password': NO_CONTENT })
    const { user } = renderForgot()
    await user.type(screen.getByLabelText('Email'), 'jane@example.com{Enter}')
    await screen.findByTestId('forgot-sent')
    expect(server.calls('POST /forgot-password')).toHaveLength(1)
  })

  it('lets the person try another address after one was sent', async () => {
    mockServer({ 'POST /forgot-password': NO_CONTENT })
    const { user } = renderForgot()
    await user.type(screen.getByLabelText('Email'), 'jane@example.com')
    await user.click(screen.getByTestId('forgot-submit'))
    await user.click(await screen.findByTestId('forgot-again'))
    expect(screen.getByLabelText('Email')).toHaveValue('jane@example.com')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('It happens.')
  })

  it('shows what the server said when the email is not known', async () => {
    mockServer({ 'POST /forgot-password': fail('Sorry, we could not find your account.') })
    const { user } = renderForgot()
    await user.type(screen.getByLabelText('Email'), 'nobody@example.com')
    await user.click(screen.getByTestId('forgot-submit'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Sorry, we could not find your account.')
    expect(screen.getByTestId('forgot-submit')).toBeEnabled()
    expect(screen.queryByTestId('forgot-sent')).not.toBeInTheDocument()
  })

  it('says so when the server cannot be reached', async () => {
    mockServer({
      'POST /forgot-password': () => {
        throw new TypeError('Failed to fetch')
      },
    })
    const { user } = renderForgot()
    await user.type(screen.getByLabelText('Email'), 'jane@example.com')
    await user.click(screen.getByTestId('forgot-submit'))
    expect(await screen.findByRole('alert')).toHaveTextContent('We could not reach Skyclerk.')
  })

  it('shows it is working and ignores a second send while it waits', async () => {
    let answer: (reply: Reply) => void = () => {}
    const server = mockServer({ 'POST /forgot-password': () => new Promise<Reply>((resolve) => (answer = resolve)) })
    const { user } = renderForgot()
    await user.type(screen.getByLabelText('Email'), 'jane@example.com')
    await user.click(screen.getByTestId('forgot-submit'))
    await waitFor(() => expect(screen.getByTestId('forgot-submit')).toBeDisabled())
    expect(screen.getByTestId('forgot-submit')).toHaveAttribute('aria-busy', 'true')
    await user.type(screen.getByLabelText('Email'), '{Enter}')
    expect(server.calls('POST /forgot-password')).toHaveLength(1)
    answer(NO_CONTENT)
    await screen.findByTestId('forgot-sent')
  })

  it('offers the email of the last sign-in on this browser', () => {
    signIn({ token: 'old', userId: 1, email: 'last@example.com' })
    signOut()
    renderForgot()
    expect(screen.getByLabelText('Email')).toHaveValue('last@example.com')
  })
})
