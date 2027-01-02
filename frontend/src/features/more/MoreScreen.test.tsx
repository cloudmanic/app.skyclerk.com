//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { version } from '../../../package.json'
import { memberFixture } from '../../api/testing'
import type { Me } from '../../api/types'
import { getSession } from '../../lib/session'
import { renderScreen, TEST_ACCOUNT, TEST_ME } from '../../test/render'
import { fail, json, mockServer, NO_CONTENT, type Handler } from '../../test/server'
import { LINKS, MoreScreen } from './MoreScreen'
import { at, JANE_MEMBER, makeBilling, ME_MEMBER, ME_TWO, meRoute, OTHER_ACCOUNT, SAM_OWNS } from './testData'

const MEMBERS = `GET ${at('/members')}`

/** Draws the More screen for a person, with a trial as their subscription. In somebody else's business they are a member. */
function renderMore(me: Me = TEST_ME, routes: Record<string, Handler> = {}) {
  const members = json(SAM_OWNS)
  const server = mockServer({ ...meRoute(me), [`GET ${at('/account/billing')}`]: json(makeBilling()), [MEMBERS]: members, 'GET /api/v3/2/members': members, ...routes })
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

  it('links to the places the phone bar has no room for, every settings screen, the reports and the help pages', async () => {
    renderMore()
    expect(await screen.findByText('Roles and hourly rates')).toBeInTheDocument()
    expect(screen.getByText('Invoices').closest('a')).toHaveAttribute('href', '/invoices')
    const links: Record<string, string> = {
      Time: '/time',
      Profile: '/settings/profile',
      Password: '/settings/password',
      'Business profile': '/settings/business',
      'Invoice settings': '/settings/invoices',
      'Time settings': '/settings/time',
      'Account settings': '/settings/account',
      People: '/settings/users',
      'Clients & contacts': '/settings/clients',
      Tasks: '/settings/tasks',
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

  it('has Time and Invoices first, and only where there is no sidebar', async () => {
    renderMore(ME_TWO)
    await screen.findByText('Invoices')
    const work = screen.getByRole('heading', { level: 2, name: 'Your work' }).closest('section') as HTMLElement
    expect(screen.getAllByRole('heading', { level: 2 })[0]).toHaveTextContent('Your work')
    expect(work).toHaveClass('lg:hidden')
    expect(within(work).getAllByRole('link').map((link) => link.textContent)).toEqual(['TimeHours and timers', 'InvoicesWhat you are owed'])
  })

  it('shows Invoices to an admin', async () => {
    renderMore(ME_MEMBER, { [MEMBERS]: json([memberFixture({ role: 'admin' })]) })
    expect(await screen.findByText('Invoices')).toBeInTheDocument()
  })

  it('never shows Invoices to a member, also not before the role is known', async () => {
    let answer: (reply: ReturnType<typeof json>) => void = () => {}
    renderMore(ME_MEMBER, { [MEMBERS]: () => new Promise((resolve) => (answer = resolve)) })
    await waitFor(() => expect(screen.getByTestId('person')).toHaveTextContent('Jane Baker'))
    expect(screen.queryByText('Invoices')).toBeNull()
    await act(async () => answer(json([memberFixture()])))
    expect(screen.queryByText('Invoices')).toBeNull()
    expect(screen.getByText('Time').closest('a')).toHaveAttribute('href', '/time')
  })

  it('promises nothing for later', async () => {
    renderMore()
    await screen.findByText('Invoices')
    expect(screen.queryByText('Coming later')).toBeNull()
    expect(screen.queryByText('Time Tracking')).toBeNull()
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

  it('shows People and Invoice settings to an admin once the role is known, and never to a member', async () => {
    let answer: (reply: ReturnType<typeof json>) => void = () => {}
    const asked = renderMore(ME_MEMBER, { [`GET ${at('/members')}`]: () => new Promise((resolve) => (answer = resolve)) })
    await waitFor(() => expect(asked.server.calls(`GET ${at('/members')}`)).toHaveLength(1))
    expect(screen.queryByText('People')).not.toBeInTheDocument()
    expect(screen.queryByText('Invoice settings')).not.toBeInTheDocument()
    answer(json([{ ...JANE_MEMBER, role: 'admin' }]))
    expect(await screen.findByText('People')).toBeInTheDocument()
    expect(screen.getByText('Numbers, terms, taxes and the look')).toBeInTheDocument()
    asked.unmount()

    const { server, client } = renderMore(ME_MEMBER)
    await waitFor(() => expect(client.getQueryState(['account', 1, 'members', 'list', 'active'])?.status).toBe('success'))
    expect(screen.getByText('Account settings')).toBeInTheDocument()
    expect(screen.queryByText('People')).not.toBeInTheDocument()
    expect(screen.queryByText('Invoice settings')).not.toBeInTheDocument()
    expect(server.calls(`GET ${at('/users')}`)).toHaveLength(0)
  })

  it('shows Clients & contacts and Tasks to the owner, and never to a member', async () => {
    const asked = renderMore()
    expect(await screen.findByText('Who you bill and who you pay')).toBeInTheDocument()
    expect(screen.getByText('The kinds of work you do')).toBeInTheDocument()
    asked.unmount()

    const { client } = renderMore(ME_MEMBER)
    await waitFor(() => expect(client.getQueryState(['account', 1, 'members', 'list', 'active'])?.status).toBe('success'))
    expect(screen.getByText('Categories & labels')).toBeInTheDocument()
    expect(screen.queryByText('Clients & contacts')).not.toBeInTheDocument()
    expect(screen.queryByText('Tasks')).not.toBeInTheDocument()
  })

  it('lists the accounts, says which ones the person owns and marks the open one', async () => {
    renderMore(ME_TWO)
    const open = await screen.findByTestId('account-1')
    expect(open).toHaveAttribute('aria-current', 'true')
    expect(open).toHaveTextContent('Hilltop Bakery')
    expect(open).toHaveTextContent('Owner')
    expect(open).toHaveTextContent('you’re here')
    const other = screen.getByTestId('account-2')
    expect(other).not.toHaveAttribute('aria-current')
    expect(other).toHaveTextContent('Second Shop')
    // An admin and a member look the same from here, so nothing is said about either.
    expect(other).not.toHaveTextContent(/Owner|Admin|Member/)
    expect(other).toHaveAccessibleName('Switch to Second Shop')
    expect(open).toHaveAccessibleName('Hilltop Bakery, Owner, open now')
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

  describe('starred accounts', () => {
    const STAR_OTHER = 'PUT /api/v3/2/account/star'
    const THIRD = { ...OTHER_ACCOUNT, id: 3, name: 'Able Bikes', owner_id: 7 }

    /** The names of the accounts under a heading, in the order they are drawn. */
    function namesUnder(title: string): string[] {
      const section = screen.getByRole('heading', { name: title }).closest('section') as HTMLElement
      return within(section)
        .getAllByTestId(/^account-\d+$/)
        .map((row) => row.getAttribute('data-testid') as string)
    }

    it('shows one list and an empty star on every account when none is starred', async () => {
      renderMore({ ...TEST_ME, accounts: [TEST_ACCOUNT, OTHER_ACCOUNT, THIRD] })
      await screen.findByTestId('account-1')
      expect(namesUnder('Your accounts')).toEqual(['account-3', 'account-1', 'account-2'])
      expect(screen.queryByRole('heading', { name: 'Starred accounts' })).not.toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: 'Other accounts' })).not.toBeInTheDocument()
      const star = screen.getByRole('button', { name: 'Star Second Shop' })
      expect(star).toHaveAttribute('data-testid', 'star-2')
      expect(star).toHaveAttribute('aria-pressed', 'false')
      expect(screen.getAllByTestId(/^star-\d+$/)).toHaveLength(3)
    })

    it('shows the starred accounts first and the others below, each in alphabetical order', async () => {
      const fourth = { ...OTHER_ACCOUNT, id: 4, name: 'Zed Farm', starred: true }
      renderMore({ ...TEST_ME, accounts: [fourth, { ...TEST_ACCOUNT, starred: true }, OTHER_ACCOUNT, THIRD] })
      await screen.findByTestId('account-1')
      expect(namesUnder('Starred accounts')).toEqual(['account-1', 'account-4'])
      expect(namesUnder('Other accounts')).toEqual(['account-3', 'account-2'])
      expect(screen.queryByRole('heading', { name: 'Your accounts' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Remove the star from Zed Farm' })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByRole('button', { name: 'Star Able Bikes' })).toHaveAttribute('aria-pressed', 'false')
      // The starred list comes before the other one on the page.
      const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
      expect(headings.indexOf('Starred accounts')).toBeLessThan(headings.indexOf('Other accounts'))
      // The way to add an account is at the end of the last list of accounts.
      const other = screen.getByRole('heading', { name: 'Other accounts' }).closest('section') as HTMLElement
      expect(within(other).getByTestId('add-account')).toBeInTheDocument()
    })

    it('stars an account on a click, moves it up and does not open it', async () => {
      const { server, user } = renderMore(ME_TWO, { [STAR_OTHER]: json({ ...OTHER_ACCOUNT, starred: true }) })
      await user.click(await screen.findByTestId('star-2'))
      await waitFor(() => expect(namesUnder('Starred accounts')).toEqual(['account-2']))
      expect(namesUnder('Other accounts')).toEqual(['account-1'])
      expect(screen.getByTestId('star-2')).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByTestId('star-2')).toHaveAccessibleName('Remove the star from Second Shop')
      await waitFor(() => expect(server.calls(STAR_OTHER)).toHaveLength(1))
      expect(server.calls(STAR_OTHER)[0].body).toEqual({ starred: true })
      expect(getSession().accountId).toBe(1)
      expect(screen.getByTestId('account-1')).toHaveAttribute('aria-current', 'true')
      expect(screen.queryByTestId('toast')).not.toBeInTheDocument()
    })

    it('takes a star off on a click and goes back to one list', async () => {
      const me = { ...TEST_ME, accounts: [TEST_ACCOUNT, { ...OTHER_ACCOUNT, starred: true }] }
      const { server, user } = renderMore(me, { [STAR_OTHER]: json(OTHER_ACCOUNT) })
      await user.click(await screen.findByTestId('star-2'))
      await waitFor(() => expect(screen.queryByRole('heading', { name: 'Starred accounts' })).not.toBeInTheDocument())
      expect(namesUnder('Your accounts')).toEqual(['account-1', 'account-2'])
      await waitFor(() => expect(server.calls(STAR_OTHER)[0].body).toEqual({ starred: false }))
    })

    it('keeps one list with the way to add in it when every account is starred', async () => {
      renderMore({ ...TEST_ME, accounts: [{ ...TEST_ACCOUNT, starred: true }, { ...OTHER_ACCOUNT, starred: true }] })
      await screen.findByTestId('account-1')
      expect(namesUnder('Starred accounts')).toEqual(['account-1', 'account-2'])
      expect(screen.queryByRole('heading', { name: 'Other accounts' })).not.toBeInTheDocument()
      const starred = screen.getByRole('heading', { name: 'Starred accounts' }).closest('section') as HTMLElement
      expect(within(starred).getByTestId('add-account')).toBeInTheDocument()
      expect(screen.getAllByTestId('add-account')).toHaveLength(1)
    })

    it('lets a member star, and offers them no way to add', async () => {
      const me = { ...TEST_ME, accounts: [{ ...TEST_ACCOUNT, owner_id: 8 }, OTHER_ACCOUNT] }
      const { user } = renderMore(me, { [STAR_OTHER]: json({ ...OTHER_ACCOUNT, starred: true }) })
      await user.click(await screen.findByTestId('star-2'))
      await waitFor(() => expect(namesUnder('Starred accounts')).toEqual(['account-2']))
      expect(screen.queryByTestId('add-account')).not.toBeInTheDocument()
    })

    it('puts the account back and says why when the server refuses', async () => {
      const { user } = renderMore(ME_TWO, { [STAR_OTHER]: fail('Account not found.') })
      await user.click(await screen.findByTestId('star-2'))
      expect(await screen.findByTestId('dialog-message')).toHaveTextContent('Account not found.')
      expect(namesUnder('Your accounts')).toEqual(['account-1', 'account-2'])
      expect(screen.getByTestId('star-2')).toHaveAttribute('aria-pressed', 'false')
    })

    it('shows no star to someone with one account', async () => {
      renderMore()
      await waitFor(() => expect(screen.getByTestId('person')).toHaveTextContent('Jane Baker'))
      expect(screen.queryByTestId(/^star-/)).not.toBeInTheDocument()
    })
  })

  it('adds an account and opens it', async () => {
    const added = { id: 3, name: 'Side Gig', owner_id: 7, locale: 'en-US', currency: 'USD', starred: false }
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
