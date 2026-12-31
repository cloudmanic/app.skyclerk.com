//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderScreen, TEST_ME } from '../../test/render'
import { json, mockServer } from '../../test/server'
import { RegisterScreen } from './RegisterScreen'
import type { TurnstileCheck } from './useTurnstile'

// The real check needs Cloudflare's script, so the screen is given one that has already passed.
const turnstile = vi.hoisted(() => ({ check: null as unknown as TurnstileCheck }))
vi.mock('./useTurnstile', () => ({ useTurnstile: () => turnstile.check }))

beforeEach(() => {
  turnstile.check = { status: 'solved', token: 'ts-token-1', problem: null, mount: vi.fn(), reset: vi.fn(), retry: vi.fn() }
})

describe('RegisterScreen', () => {
  it('shows an empty form to a visitor', () => {
    renderScreen(<RegisterScreen />, { route: '/register', signedIn: false })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Let’s set up your books.')
    expect(screen.getByLabelText('First name')).toHaveValue('')
    expect(screen.getByLabelText('Email')).toHaveValue('')
    expect(screen.getByLabelText('Company name')).toBeInTheDocument()
  })

  it('sends someone who is signed in to the app', async () => {
    const { location } = renderScreen(<RegisterScreen />, { route: '/register', signedIn: true })
    await waitFor(() => expect(location()).toBe('/'))
    expect(screen.queryByLabelText('First name')).not.toBeInTheDocument()
  })

  it('sends someone who is signed in to the app even when the address fills in fields', async () => {
    const { location } = renderScreen(<RegisterScreen />, { route: '/register?email=mary@example.com&first=Mary', signedIn: true })
    await waitFor(() => expect(location()).toBe('/'))
  })

  it('still shows an invite to someone who is signed in, and says who that is', () => {
    renderScreen(<RegisterScreen />, { route: '/register?email=mary@example.com&first=Mary&last=Baker&token=invite-36', signedIn: true })
    expect(screen.getByLabelText('First name')).toHaveValue('Mary')
    expect(screen.getByTestId('register-signed-in')).toHaveTextContent(TEST_ME.email)
    expect(screen.queryByLabelText('Company name')).not.toBeInTheDocument()
  })

  it('fills the form from an invite link the server wrote without encoding', () => {
    renderScreen(<RegisterScreen />, { route: "/register?email=mary+books@example.com&first=Mary Ann&last=O'Brien&token=invite-36", signedIn: false })
    expect(screen.getByLabelText('Email')).toHaveValue('mary+books@example.com')
    expect(screen.getByLabelText('First name')).toHaveValue('Mary Ann')
    expect(screen.getByLabelText('Last name')).toHaveValue("O'Brien")
    expect(screen.queryByLabelText('Company name')).not.toBeInTheDocument()
  })

  it('decodes an invite link a mail program encoded', () => {
    renderScreen(<RegisterScreen />, { route: '/register?email=mary%2Bbooks%40example.com&first=Mary%20Ann&last=O%27Brien&token=invite-36', signedIn: false })
    expect(screen.getByLabelText('Email')).toHaveValue('mary+books@example.com')
    expect(screen.getByLabelText('First name')).toHaveValue('Mary Ann')
    expect(screen.getByLabelText('Last name')).toHaveValue("O'Brien")
  })

  it('fills in fields without an invite and still asks for the company', () => {
    renderScreen(<RegisterScreen />, { route: '/register?email=mary@example.com', signedIn: false })
    expect(screen.getByLabelText('Email')).toHaveValue('mary@example.com')
    expect(screen.getByLabelText('Company name')).toBeInTheDocument()
  })

  it('sends the invite code from the address and opens the app after sign-up', async () => {
    const server = mockServer({ 'POST /register': json({ user_id: 55, access_token: 'tok-new', account_id: 33 }) })
    const { user, location } = renderScreen(<RegisterScreen />, { route: '/register?email=mary@example.com&first=Mary&last=Baker&token=invite-36', signedIn: false })
    await user.type(screen.getByLabelText('Password'), 'secret-1')
    await user.type(screen.getByLabelText('Enter your password again'), 'secret-1')
    await user.click(screen.getByTestId('register-submit'))
    await waitFor(() => expect(location()).toBe('/'))
    expect(server.calls('POST /register')[0].body).toMatchObject({ token: 'invite-36', email: 'mary@example.com', first: 'Mary', last: 'Baker', company: '' })
  })
})
