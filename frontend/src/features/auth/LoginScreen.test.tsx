//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { config } from '../../lib/config'
import { getSession, signIn, signOut } from '../../lib/session'
import { renderScreen } from '../../test/render'
import { fail, json, mockServer } from '../../test/server'
import { LoginScreen } from './LoginScreen'

/** Draws the sign-in screen signed out. */
function renderLogin(route = '/login') {
  return renderScreen(<LoginScreen />, { route, signedIn: false })
}

describe('LoginScreen', () => {
  it('shows the headline, the fields and the ways out', () => {
    renderLogin()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Welcome back.')
    expect(screen.getByLabelText('Email')).toBeInTheDocument()
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password')
    expect(screen.getByTestId('login-forgot')).toHaveAttribute('href', '/forgot-password')
    expect(screen.getByTestId('login-register')).toHaveAttribute('href', '/register')
    expect(document.title).toBe('Skyclerk | Sign in')
  })

  it('signs in and stores the token, the user and the email', async () => {
    const server = mockServer({ 'POST /oauth/token': json({ access_token: 'tok-1', user_id: 42, token_type: 'bearer' }) })
    const { user } = renderLogin()
    await user.type(screen.getByLabelText('Email'), ' jane@example.com ')
    await user.type(screen.getByLabelText('Password'), 'secret-1')
    await user.click(screen.getByTestId('login-submit'))

    await waitFor(() => expect(getSession().token).toBe('tok-1'))
    expect(getSession().userId).toBe(42)
    expect(getSession().email).toBe('jane@example.com')
    expect(server.calls('POST /oauth/token')[0].body).toMatchObject({ username: 'jane@example.com', password: 'secret-1', grant_type: 'password' })
  })

  it('signs in when Enter is pressed in the password field', async () => {
    mockServer({ 'POST /oauth/token': json({ access_token: 'tok-2', user_id: 9 }) })
    const { user } = renderLogin()
    await user.type(screen.getByLabelText('Email'), 'jane@example.com')
    await user.type(screen.getByLabelText('Password'), 'secret-1{Enter}')
    await waitFor(() => expect(getSession().userId).toBe(9))
  })

  it('shows what the server said when the sign-in is refused', async () => {
    mockServer({ 'POST /oauth/token': fail('Sorry, we could not find your account.') })
    const { user } = renderLogin()
    await user.type(screen.getByLabelText('Email'), 'jane@example.com')
    await user.type(screen.getByLabelText('Password'), 'wrong-one')
    await user.click(screen.getByTestId('login-submit'))

    expect(await screen.findByRole('alert')).toHaveTextContent('Sorry, we could not find your account.')
    expect(getSession().token).toBeNull()
    expect(screen.getByTestId('login-submit')).toBeEnabled()
  })

  it('asks for both fields before it calls the server', async () => {
    const server = mockServer()
    const { user } = renderLogin()
    await user.click(screen.getByTestId('login-submit'))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your email address and your password.')
    expect(server.requests).toHaveLength(0)
  })

  it('offers the email of the last sign-in on this browser', () => {
    signIn({ token: 'old', userId: 1, email: 'last@example.com' })
    signOut()
    renderLogin()
    expect(screen.getByLabelText('Email')).toHaveValue('last@example.com')
  })

  it('ignores an email and a password in the address in a normal build', () => {
    renderLogin('/login?email=seeded%40skyclerk.com&password=foobar123')
    expect(screen.getByLabelText('Email')).toHaveValue('')
    expect(screen.getByLabelText('Password')).toHaveValue('')
  })

  it('shows the note a password reset leaves in the address', () => {
    renderLogin('/login?success=Your%20password%20was%20successfully%20reset.')
    expect(screen.getByRole('status')).toHaveTextContent('Your password was successfully reset.')
  })
})

describe('LoginScreen in a sandbox build', () => {
  afterEach(() => {
    config.previewLogin = false
  })

  it('fills in the form from the address and waits for the person to press the button', async () => {
    config.previewLogin = true
    const server = mockServer({ 'POST /oauth/token': json({ access_token: 'tok-3', user_id: 7 }) })
    const { user } = renderLogin('/login?email=seeded%40skyclerk.com&password=foobar123')
    expect(screen.getByLabelText('Email')).toHaveValue('seeded@skyclerk.com')
    expect(screen.getByLabelText('Password')).toHaveValue('foobar123')
    expect(server.requests).toHaveLength(0)

    await user.click(screen.getByTestId('login-submit'))
    await waitFor(() => expect(getSession().userId).toBe(7))
    expect(server.calls('POST /oauth/token')[0].body).toMatchObject({ username: 'seeded@skyclerk.com', password: 'foobar123' })
  })

  it('prefers the email in the address to the one of the last sign-in', () => {
    config.previewLogin = true
    signIn({ token: 'old', userId: 1, email: 'last@example.com' })
    signOut()
    renderLogin('/login?email=empty%40skyclerk.com&password=foobar123')
    expect(screen.getByLabelText('Email')).toHaveValue('empty@skyclerk.com')
  })

  it('still offers the email of the last sign-in when the address has none', () => {
    config.previewLogin = true
    signIn({ token: 'old', userId: 1, email: 'last@example.com' })
    signOut()
    renderLogin()
    expect(screen.getByLabelText('Email')).toHaveValue('last@example.com')
    expect(screen.getByLabelText('Password')).toHaveValue('')
  })
})
