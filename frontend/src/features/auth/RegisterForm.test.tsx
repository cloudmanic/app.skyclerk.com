//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { track } from '../../lib/analytics'
import { config } from '../../lib/config'
import { getSession } from '../../lib/session'
import { renderScreen, TEST_ME } from '../../test/render'
import { fail, json, mockServer, type Reply } from '../../test/server'
import type { Invite } from './invite'
import { RegisterForm } from './RegisterForm'
import type { TurnstileCheck } from './useTurnstile'

// The real check needs Cloudflare's script, so the form is given a check in whatever state a test needs.
const turnstile = vi.hoisted(() => ({ check: null as unknown as TurnstileCheck }))
vi.mock('./useTurnstile', () => ({ useTurnstile: () => turnstile.check }))
vi.mock('../../lib/analytics', async (original) => ({ ...(await original<typeof import('../../lib/analytics')>()), track: vi.fn() }))

const NO_INVITE: Invite = { email: '', first: '', last: '', token: '' }
const INVITE: Invite = { email: 'mary@example.com', first: 'Mary Ann', last: "O'Brien", token: 'invite-36-chars' }
const GOOD_ANSWER = json({ user_id: 55, access_token: 'tok-new', account_id: 33 })

/** Puts the security check in one state. */
function checkIn(values: Partial<TurnstileCheck> = {}) {
  turnstile.check = { status: 'solved', token: 'ts-token-1', problem: null, mount: vi.fn(), reset: vi.fn(), retry: vi.fn(), ...values }
}

/** Draws the form. */
function renderForm(invite: Invite = NO_INVITE, signedIn = false) {
  return renderScreen(<RegisterForm invite={invite} />, { route: '/register', signedIn })
}

/** Fills in every field of a normal sign-up. */
async function fillIn(user: ReturnType<typeof renderForm>['user'], values: Partial<Record<'first' | 'last' | 'email' | 'password' | 'confirm' | 'company', string>> = {}) {
  const all = { first: 'Jane', last: 'Baker', email: 'jane@example.com', password: 'secret-1', confirm: 'secret-1', company: '', ...values }
  if (all.first) await user.type(screen.getByLabelText('First name'), all.first)
  if (all.last) await user.type(screen.getByLabelText('Last name'), all.last)
  if (all.email) await user.type(screen.getByLabelText('Email'), all.email)
  if (all.password) await user.type(screen.getByLabelText('Password'), all.password)
  if (all.confirm) await user.type(screen.getByLabelText('Enter your password again'), all.confirm)
  if (all.company) await user.type(screen.getByLabelText('Company name'), all.company)
}

beforeEach(() => {
  checkIn()
  vi.mocked(track).mockClear()
})

describe('RegisterForm', () => {
  it('shows the headline, every field, the terms and the way to sign in', () => {
    renderForm()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Let’s set up your books.')
    expect(screen.getByTestId('register-intro')).toHaveTextContent('Free for 15 days. No card needed.')
    expect(screen.getByLabelText('First name')).toHaveAttribute('autocomplete', 'given-name')
    expect(screen.getByLabelText('Last name')).toHaveAttribute('autocomplete', 'family-name')
    expect(screen.getByLabelText('Email')).toHaveAttribute('type', 'email')
    expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'new-password')
    expect(screen.getByLabelText('Enter your password again')).toHaveAttribute('type', 'password')
    expect(screen.getByLabelText('Company name')).toHaveAttribute('maxlength', '50')
    expect(screen.getByText('Your email is your username.')).toBeInTheDocument()
    expect(screen.getByText('6 characters or more. At least one number is best.')).toBeInTheDocument()
    expect(screen.getByText('Optional. Or non-profit, organization, group, school, etc.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', 'https://skyclerk.com/terms-of-service')
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', 'https://skyclerk.com/privacy-policy')
    expect(screen.getByRole('link', { name: 'Refund' })).toHaveAttribute('href', 'https://skyclerk.com/refunds')
    expect(screen.getByRole('link', { name: 'Refund' })).toHaveAttribute('target', '_blank')
    expect(screen.getByTestId('register-login')).toHaveAttribute('href', '/login')
    expect(screen.getByTestId('security-check')).toBeInTheDocument()
    expect(screen.getByTestId('register-submit')).toHaveTextContent('Create account')
    expect(screen.queryByTestId('register-signed-in')).not.toBeInTheDocument()
    expect(document.title).toBe('Skyclerk | Create your account')
  })

  it('gives the reasons to sign up beside the form and under it', () => {
    renderForm()
    const reasons = screen.getAllByTestId('why-skyclerk')
    expect(reasons).toHaveLength(2)
    expect(reasons[0]).toHaveClass('hidden', 'md:flex')
    expect(reasons[1]).toHaveClass('md:hidden')
    expect(within(reasons[1]).getByText('Great customer service.')).toBeInTheDocument()
  })

  it('offers the name the server would give the business', async () => {
    const { user } = renderForm()
    await user.type(screen.getByLabelText('First name'), 'Jane')
    expect(screen.getByLabelText('Company name')).toHaveAttribute('placeholder', "Jane's Skyclerk")
  })

  it('marks every field that is wrong, puts the keyboard in the first and calls nothing', async () => {
    const server = mockServer()
    const { user } = renderForm()
    await user.click(screen.getByTestId('register-submit'))

    expect(screen.getByText('Please provide your first name.')).toBeInTheDocument()
    expect(screen.getByText('Please provide your last name.')).toBeInTheDocument()
    expect(screen.getByText('Please provide an email.')).toBeInTheDocument()
    expect(screen.getByText('Please choose a password.')).toBeInTheDocument()
    expect(screen.getByLabelText('First name')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('First name')).toHaveFocus()
    expect(screen.queryByTestId('form-error')).not.toBeInTheDocument()
    expect(server.requests).toHaveLength(0)
  })

  it('does not mark anything before the first try, and clears a mark as the field is fixed', async () => {
    const { user } = renderForm()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('register-submit'))
    await user.type(screen.getByLabelText('First name'), 'Jane')
    expect(screen.queryByText('Please provide your first name.')).not.toBeInTheDocument()
    expect(screen.getByText('Please provide your last name.')).toBeInTheDocument()
  })

  it('refuses an email that is not one', async () => {
    const server = mockServer()
    const { user } = renderForm()
    await fillIn(user, { email: 'jane.example.com' })
    await user.click(screen.getByTestId('register-submit'))
    expect(screen.getByText('That does not look like an email address.')).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveFocus()
    expect(server.requests).toHaveLength(0)
  })

  it('refuses a short password', async () => {
    const server = mockServer()
    const { user } = renderForm()
    await fillIn(user, { password: '12345', confirm: '12345' })
    await user.click(screen.getByTestId('register-submit'))
    expect(screen.getByText('Your password needs at least 6 characters.')).toBeInTheDocument()
    expect(server.requests).toHaveLength(0)
  })

  it('refuses passwords that do not match', async () => {
    const server = mockServer()
    const { user } = renderForm()
    await fillIn(user, { confirm: 'secret-2' })
    await user.click(screen.getByTestId('register-submit'))
    expect(screen.getByText('Your passwords did not match each other.')).toBeInTheDocument()
    expect(screen.getByLabelText('Enter your password again')).toHaveFocus()
    expect(server.requests).toHaveLength(0)
  })

  it('signs up, signs in, counts the sign-up and opens the app', async () => {
    const server = mockServer({ 'POST /register': GOOD_ANSWER })
    const { user, location } = renderForm()
    await fillIn(user, { first: ' Jane ', last: ' Baker ', email: ' jane@example.com ', company: ' Hilltop Bakery ' })
    await user.click(screen.getByTestId('register-submit'))

    await waitFor(() => expect(location()).toBe('/'))
    expect(server.calls('POST /register')[0].body).toEqual({
      client_id: config.clientId,
      password: 'secret-1',
      email: 'jane@example.com',
      first: 'Jane',
      last: 'Baker',
      company: 'Hilltop Bakery',
      token: '',
      turnstile_token: 'ts-token-1',
    })
    expect(getSession()).toEqual({ token: 'tok-new', userId: 55, accountId: 33, email: 'jane@example.com' })
    expect(track).toHaveBeenCalledWith('register', { accountId: 33 })
    expect(turnstile.check.reset).not.toHaveBeenCalled()
  })

  it('signs up when Enter is pressed in a field', async () => {
    const server = mockServer({ 'POST /register': GOOD_ANSWER })
    const { user, location } = renderForm()
    await fillIn(user, { confirm: 'secret-1{Enter}' })
    await waitFor(() => expect(location()).toBe('/'))
    expect(server.calls('POST /register')).toHaveLength(1)
  })

  it('fills in an invite, asks for no company and sends the invite code', async () => {
    const server = mockServer({ 'POST /register': GOOD_ANSWER })
    const { user, location } = renderForm(INVITE)
    expect(screen.getByTestId('register-intro')).toHaveTextContent('You were invited to a business on Skyclerk.')
    expect(screen.getByLabelText('First name')).toHaveValue('Mary Ann')
    expect(screen.getByLabelText('Last name')).toHaveValue("O'Brien")
    expect(screen.getByLabelText('Email')).toHaveValue('mary@example.com')
    expect(screen.queryByLabelText('Company name')).not.toBeInTheDocument()
    expect(screen.queryByText('Your business')).not.toBeInTheDocument()

    await user.type(screen.getByLabelText('Password'), 'secret-1')
    await user.type(screen.getByLabelText('Enter your password again'), 'secret-1')
    await user.click(screen.getByTestId('register-submit'))
    await waitFor(() => expect(location()).toBe('/'))
    expect(server.calls('POST /register')[0].body).toMatchObject({ email: 'mary@example.com', first: 'Mary Ann', last: "O'Brien", company: '', token: 'invite-36-chars' })
  })

  it.each([
    ['still loading', { status: 'loading', token: null } as const],
    ['waiting for the person', { status: 'ready', token: null } as const],
  ])('asks for the security check when it is %s', async (_name, state) => {
    checkIn(state)
    const server = mockServer()
    const { user } = renderForm()
    await fillIn(user)
    await user.click(screen.getByTestId('register-submit'))
    expect(screen.getByTestId('form-error')).toHaveTextContent('Please complete the security check before signing up.')
    expect(server.requests).toHaveLength(0)
  })

  it('says why the security check failed and lets the person try it again', async () => {
    checkIn({ status: 'failed', token: null, problem: 'The security check could not load.' })
    const server = mockServer()
    const { user } = renderForm()
    expect(within(screen.getByTestId('security-check')).getByRole('alert')).toHaveTextContent('The security check could not load.')
    await fillIn(user)
    await user.click(screen.getByTestId('register-submit'))
    expect(screen.getByTestId('form-error')).toHaveTextContent('The security check could not load.')
    expect(server.requests).toHaveLength(0)

    await user.click(screen.getByTestId('security-retry'))
    expect(turnstile.check.retry).toHaveBeenCalledTimes(1)
  })

  it('stops a sign-up whose security check has run out since it was passed', async () => {
    const server = mockServer()
    const { user } = renderForm()
    await fillIn(user)
    // Cloudflare ends a token after a few minutes; the hook then holds none.
    checkIn({ status: 'ready', token: null })
    await user.type(screen.getByLabelText('Company name'), 'x')
    await user.click(screen.getByTestId('register-submit'))
    expect(screen.getByTestId('form-error')).toHaveTextContent('Please complete the security check before signing up.')
    expect(server.requests).toHaveLength(0)
  })

  it.each([
    'Looks like you already have an account.',
    'Email address is not a valid format.',
    'The password filed must be at least 6 characters long.',
    'Your invite token is not found.',
    'Please complete the security check and try again.',
    'First name and last name fields are required.',
  ])('shows what the server said and starts the security check over: %s', async (message) => {
    mockServer({ 'POST /register': fail(message) })
    const { user, location } = renderForm()
    await fillIn(user)
    await user.click(screen.getByTestId('register-submit'))

    expect(await screen.findByTestId('form-error')).toHaveTextContent(message)
    expect(turnstile.check.reset).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('register-submit')).toBeEnabled()
    expect(getSession().token).toBeNull()
    expect(track).not.toHaveBeenCalled()
    expect(location()).toBe('/register')
    // What was typed is kept, so the person only fixes what was wrong.
    expect(screen.getByLabelText('Email')).toHaveValue('jane@example.com')
    expect(screen.getByLabelText('Password')).toHaveValue('secret-1')
  })

  it('says the server had a problem when it broke without a word', async () => {
    mockServer({ 'POST /register': { status: 500 } })
    const { user } = renderForm()
    await fillIn(user)
    await user.click(screen.getByTestId('register-submit'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('An issue with our server happened. Please try again. If you have further issues please contact help@skyclerk.com.')
    expect(turnstile.check.reset).toHaveBeenCalledTimes(1)
  })

  it('says so when the server cannot be reached', async () => {
    mockServer({
      'POST /register': () => {
        throw new TypeError('Failed to fetch')
      },
    })
    const { user } = renderForm()
    await fillIn(user)
    await user.click(screen.getByTestId('register-submit'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('We could not reach Skyclerk.')
  })

  it('shows it is working and ignores a second send while it waits', async () => {
    let answer: (reply: Reply) => void = () => {}
    const server = mockServer({ 'POST /register': () => new Promise<Reply>((resolve) => (answer = resolve)) })
    const { user, location } = renderForm()
    await fillIn(user)
    await user.click(screen.getByTestId('register-submit'))
    await waitFor(() => expect(screen.getByTestId('register-submit')).toBeDisabled())
    expect(screen.getByTestId('register-submit')).toHaveAttribute('aria-busy', 'true')
    await user.type(screen.getByLabelText('Company name'), '{Enter}')
    expect(server.calls('POST /register')).toHaveLength(1)
    answer(GOOD_ANSWER)
    await waitFor(() => expect(location()).toBe('/'))
  })

  it('says who is signed in when an invite is opened on a browser in use, and replaces that sign-in', async () => {
    mockServer({ 'POST /register': GOOD_ANSWER })
    const { user, location, client } = renderForm(INVITE, true)
    client.setQueryData(['me', TEST_ME.id], TEST_ME)
    expect(screen.getByTestId('register-signed-in')).toHaveTextContent(`This browser is signed in as ${TEST_ME.email}.`)
    expect(screen.getByRole('link', { name: /Back to the app/ })).toHaveAttribute('href', '/')

    await user.type(screen.getByLabelText('Password'), 'secret-1')
    await user.type(screen.getByLabelText('Enter your password again'), 'secret-1')
    await user.click(screen.getByTestId('register-submit'))
    await waitFor(() => expect(location()).toBe('/'))
    expect(getSession()).toEqual({ token: 'tok-new', userId: 55, accountId: 33, email: 'mary@example.com' })
    // Nothing loaded for the person before may be left for the new one.
    expect(client.getQueryData(['me', TEST_ME.id])).toBeUndefined()
  })
})
