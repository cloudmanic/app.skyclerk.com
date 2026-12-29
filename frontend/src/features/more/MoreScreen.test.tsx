//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { version } from '../../../package.json'
import type { Me } from '../../api/types'
import { getSession } from '../../lib/session'
import { renderScreen, TEST_ME } from '../../test/render'
import { fail, json, mockServer, NO_CONTENT, type Handler } from '../../test/server'
import { LINKS, MoreScreen } from './MoreScreen'
import { at, makeBilling, ME_MEMBER, ME_TWO, meRoute } from './testData'

/** Draws the More screen for a person, with a trial as their subscription. */
function renderMore(me: Me = TEST_ME, routes: Record<string, Handler> = {}) {
  const server = mockServer({ ...meRoute(me), [`GET ${at('/account/billing')}`]: json(makeBilling()), ...routes })
  return { server, ...renderScreen(<MoreScreen />, { route: '/more' }) }
}

describe('MoreScreen', () => {
  it('shows who is signed in, that they own the account, and the version', async () => {
    renderMore()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Everything else.')
    const person = screen.getByTestId('person')
    await waitFor(() => expect(person).toHaveTextContent('Jane Baker'))
    expect(person).toHaveTextContent('Owner')
    expect(person).toHaveTextContent('jane@example.com')
    expect(screen.getByTestId('version')).toHaveTextContent(`Skyclerk ${version}`)
    expect(screen.queryByText('Your accounts')).not.toBeInTheDocument()
  })

  it('links to every settings screen, the reports and the help pages', async () => {
    renderMore()
    const links: Record<string, string> = {
      Profile: '/settings/profile',
      Password: '/settings/password',
      'Account settings': '/settings/account',
      Users: '/settings/users',
      Contacts: '/settings/contacts',
      'Categories & labels': '/settings/categories-labels',
      Reports: '/reports',
      'Income statement': '/reports/income-statement',
      Activity: '/activity',
      'Help & support': '/support',
    }
    for (const [title, href] of Object.entries(links)) {
      expect(screen.getByText(title, { selector: 'span' }).closest('a')).toHaveAttribute('href', href)
    }
    expect((await screen.findByText('Billing')).closest('a')).toHaveAttribute('href', '/settings/billing')
    expect(screen.getByText('Terms of service').closest('a')).toHaveAttribute('href', LINKS.terms)
    expect(screen.getByText('Privacy policy').closest('a')).toHaveAttribute('href', LINKS.privacy)
    expect(screen.getByText('Privacy policy').closest('a')).toHaveAttribute('target', '_blank')
  })

  it('says where the subscription stands beside Billing', async () => {
    renderMore(TEST_ME, { [`GET ${at('/account/billing')}`]: json(makeBilling({ status: 'Active', payment_processor: 'Stripe', subscription: 'Yearly' })) })
    const row = (await screen.findByText('Billing')).closest('a') as HTMLElement
    await waitFor(() => expect(row).toHaveTextContent('Yearly'))
  })

  it('keeps the Billing row when the subscription does not load', async () => {
    const { server } = renderMore(TEST_ME, { [`GET ${at('/account/billing')}`]: { status: 500 } })
    expect(await screen.findByText('Billing')).toBeInTheDocument()
    await waitFor(() => expect(server.calls(`GET ${at('/account/billing')}`).length).toBeGreaterThan(0))
  })

  it('hides Billing and Add account from a member, and never asks for the subscription', async () => {
    const { server } = renderMore(ME_MEMBER)
    await waitFor(() => expect(screen.getByTestId('person')).toHaveTextContent('Jane Baker'))
    expect(screen.getByTestId('person')).not.toHaveTextContent('Owner')
    expect(screen.queryByText('Billing')).not.toBeInTheDocument()
    expect(screen.queryByTestId('add-account')).not.toBeInTheDocument()
    expect(screen.getByText('Account settings')).toBeInTheDocument()
    expect(server.calls(`GET ${at('/account/billing')}`)).toHaveLength(0)
  })

  it('lists the accounts with the role in each and marks the open one', async () => {
    renderMore(ME_TWO)
    const open = await screen.findByTestId('account-1')
    expect(open).toHaveAttribute('aria-current', 'true')
    expect(open).toHaveTextContent('Hilltop Bakery')
    expect(open).toHaveTextContent('Owner')
    expect(open).toHaveTextContent('you’re here')
    const other = screen.getByTestId('account-2')
    expect(other).not.toHaveAttribute('aria-current')
    expect(other).toHaveTextContent('Second Shop')
    expect(other).toHaveTextContent('Member')
    expect(other).toHaveTextContent('Switch')
  })

  it('opens another account on a click and says so', async () => {
    const { user } = renderMore(ME_TWO)
    await user.click(await screen.findByTestId('account-2'))
    expect(getSession().accountId).toBe(2)
    expect(await screen.findByTestId('toast')).toHaveTextContent('Second Shop is open.')
    await waitFor(() => expect(screen.getByTestId('account-2')).toHaveAttribute('aria-current', 'true'))
    expect(screen.queryByText('Billing')).not.toBeInTheDocument()
  })

  it('does nothing when the open account is clicked', async () => {
    const { user } = renderMore(ME_TWO)
    await user.click(await screen.findByTestId('account-1'))
    expect(getSession().accountId).toBe(1)
    expect(screen.queryByTestId('toast')).not.toBeInTheDocument()
  })

  it('adds an account and opens it', async () => {
    const added = { id: 3, name: 'Side Gig', owner_id: 7, locale: 'en-US', currency: 'USD' }
    const { server, user } = renderMore(TEST_ME, {
      [`POST ${at('/account/new')}`]: json(added),
      'GET /api/v3/3/account/billing': json(makeBilling()),
    })
    await user.click(await screen.findByTestId('add-account'))
    const dialog = screen.getByTestId('dialog')
    await user.type(within(dialog).getByLabelText('Name'), 'hilltop bakery')
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Account name is already in use.')
    expect(server.calls(`POST ${at('/account/new')}`)).toHaveLength(0)

    server.on({ 'GET /oauth/me': json({ ...TEST_ME, accounts: [...TEST_ME.accounts, added] }) })
    await user.clear(within(dialog).getByLabelText('Name'))
    await user.type(within(dialog).getByLabelText('Name'), 'Side Gig')
    await user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(getSession().accountId).toBe(3))
    expect(server.calls(`POST ${at('/account/new')}`)[0].body).toEqual({ name: 'Side Gig' })
    expect(await screen.findByTestId('toast')).toHaveTextContent('Side Gig is open.')
    expect(await screen.findByTestId('account-3')).toHaveAttribute('aria-current', 'true')
  })

  it('signs out only after a yes', async () => {
    const { server, user, location } = renderMore(TEST_ME, { 'GET /oauth/logout': NO_CONTENT })
    await user.click(screen.getByTestId('logout'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Sign out?')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(getSession().token).toBe('test-token')

    await user.click(screen.getByTestId('logout'))
    await user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(location()).toBe('/login'))
    expect(getSession().token).toBeNull()
    expect(server.calls('GET /oauth/logout')[0].query).toEqual({ access_token: 'test-token' })
  })

  it('signs out here even when the server cannot be told', async () => {
    const { user, location } = renderMore(TEST_ME, { 'GET /oauth/logout': fail('No.', 500) })
    await user.click(screen.getByTestId('logout'))
    await user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(location()).toBe('/login'))
    expect(getSession().token).toBeNull()
  })
})
