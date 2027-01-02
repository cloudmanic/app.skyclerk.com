//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen, waitFor, within } from '@testing-library/react'
import { useLocation, type RouteObject } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memberFixture, profileFixture } from '../api/testing'
import type { Me } from '../api/types'
import { Screen } from '../design/screen'
import { useMoney } from '../lib/money'
import { getSession, isSignedIn, signIn, signOut } from '../lib/session'
import { renderScreen, TEST_ACCOUNT, TEST_ME } from '../test/render'
import { fail, failFields, json, mockServer, type Handler } from '../test/server'
import { AppShell, GuestOnly, RequireSignIn } from './AppShell'
import { useShell, type EditorMode } from './shell-context'

// The real sheets belong to the screens and bring their own server calls. The frame only has to open and close them.
vi.mock('../features/ledger/EntryEditorSheet', () => ({
  /** Stands in for the entry editor: says what it was opened for and can be closed. */
  EntryEditorSheet({ mode, onClose }: { mode: EditorMode; onClose: () => void }) {
    return (
      <div role="dialog" aria-label="Entry editor">
        <p>{mode.kind === 'add' ? `Adding ${mode.type}` : `Editing entry ${mode.id}`}</p>
        <button type="button" onClick={onClose}>
          Close editor
        </button>
      </div>
    )
  },
}))
vi.mock('../features/snapclerk/SnapReceiptSheet', () => ({
  /** Stands in for the receipt sheet: can be closed. */
  SnapReceiptSheet({ onClose }: { onClose: () => void }) {
    return (
      <div role="dialog" aria-label="Receipt sheet">
        <button type="button" onClick={onClose}>
          Close receipt
        </button>
      </div>
    )
  },
}))

/** A second business the test person can open, kept in euros the German way. */
const SECOND = { id: 2, name: 'Second Account GmbH', owner_id: 99, locale: 'de-DE', currency: 'EUR', starred: false }

/** The test person with two businesses. */
const ME_WITH_TWO: Me = { ...TEST_ME, accounts: [TEST_ACCOUNT, SECOND] }

/** A screen inside the frame. It shows where it is, how it writes money, and can ask the frame for each sheet. */
function Inside() {
  const { pathname } = useLocation()
  const shell = useShell()
  const money = useMoney()
  return (
    <Screen title="Inside">
      <p data-testid="where">{pathname}</p>
      <p data-testid="money">{money(1234.5)}</p>
      <label>
        Draft
        <input />
      </label>
      <button type="button" onClick={() => shell.editEntry(41)}>
        Edit entry 41
      </button>
      <button type="button" onClick={() => shell.editEntry(42)}>
        Edit entry 42
      </button>
    </Screen>
  )
}

/** The app in small: the frame around one screen that answers every signed-in address, and the sign-in screen. */
const APP: RouteObject[] = [
  { Component: RequireSignIn, children: [{ Component: AppShell, children: [{ path: '*', Component: Inside }] }] },
  { Component: GuestOnly, children: [{ path: '/login', element: <p>Sign-in screen</p> }] },
]

/** Opens the small app at an address for a person the server answers with. */
function renderApp({ route = '/', me = json(TEST_ME), signedIn = true, routes = {} }: { route?: string; me?: Handler; signedIn?: boolean; routes?: Record<string, Handler> } = {}) {
  const server = mockServer({
    'GET /oauth/me': me,
    'GET /api/v3/1/business-profile': json(profileFixture()),
    'GET /api/v3/2/members': json([memberFixture()]),
    ...routes,
  })
  return { ...renderScreen(null, { route, path: '/__unused', routes: APP, signedIn }), server }
}

describe('RequireSignIn', () => {
  it('sends a signed-out visitor to the sign-in screen and remembers where they were going', () => {
    const { location, server } = renderApp({ route: '/ledger/12?tab=files', signedIn: false })
    expect(location()).toBe('/login?redirect_to=%2Fledger%2F12%3Ftab%3Dfiles')
    expect(screen.getByText('Sign-in screen')).toBeInTheDocument()
    expect(server.requests).toHaveLength(0)
  })

  it('remembers nothing for a visitor who was going to the first screen', () => {
    const { location } = renderApp({ route: '/', signedIn: false })
    expect(location()).toBe('/login')
  })

  it('lets a signed-in person through', async () => {
    renderApp({ route: '/ledger' })
    expect(await screen.findByTestId('where')).toHaveTextContent('/ledger')
  })

  it('shows the sign-in screen the moment the person is signed out, as from another tab', async () => {
    const { location } = renderApp({ route: '/ledger?type=income' })
    await screen.findByTestId('where')
    act(() => {
      window.localStorage.clear()
      window.dispatchEvent(new StorageEvent('storage', { key: null }))
    })
    expect(await screen.findByText('Sign-in screen')).toBeInTheDocument()
    expect(location()).toBe('/login?redirect_to=%2Fledger%3Ftype%3Dincome')
  })
})

describe('RequireSignIn after a chosen sign-out', () => {
  it('opens the plain sign-in screen, so the next person does not land on the last screen', async () => {
    const { location } = renderApp({ route: '/ledger?type=income' })
    await screen.findByTestId('where')
    act(() => signOut())
    expect(await screen.findByText('Sign-in screen')).toBeInTheDocument()
    expect(location()).toBe('/login')
  })
})

describe('GuestOnly', () => {
  it('shows a signed-out visitor the screen', () => {
    const { location } = renderApp({ route: '/login', signedIn: false })
    expect(screen.getByText('Sign-in screen')).toBeInTheDocument()
    expect(location()).toBe('/login')
  })

  it('sends someone who is already signed in to the app', async () => {
    const { location } = renderApp({ route: '/login' })
    expect(await screen.findByTestId('where')).toHaveTextContent('/')
    expect(location()).toBe('/')
  })

  it('sends them on to the page they first asked for', async () => {
    const { location } = renderApp({ route: '/login?redirect_to=%2Fledger%2F12%3Ftab%3Dfiles' })
    await screen.findByTestId('where')
    expect(location()).toBe('/ledger/12?tab=files')
  })

  it.each(['https://other.example/steal', '//other.example', '/\\other.example', 'ledger'])('does not follow the address %s, which is not a page of the app', async (target) => {
    const { location } = renderApp({ route: `/login?redirect_to=${encodeURIComponent(target)}` })
    await screen.findByTestId('where')
    expect(location()).toBe('/')
  })

  it('moves a visitor on the moment they sign in', async () => {
    const { location } = renderApp({ route: '/login?redirect_to=%2Fsnapclerk', signedIn: false })
    expect(screen.getByText('Sign-in screen')).toBeInTheDocument()
    act(() => signIn({ token: 'test-token', userId: 7, accountId: 1 }))
    expect(await screen.findByTestId('where')).toHaveTextContent('/snapclerk')
    expect(location()).toBe('/snapclerk')
  })
})

describe('AppShell', () => {
  describe('while it opens', () => {
    it('says it is opening the books until the person has loaded', async () => {
      let answer: (reply: ReturnType<typeof json>) => void = () => {}
      renderApp({ me: () => new Promise((resolve) => (answer = resolve)) })
      expect(screen.getByRole('status', { name: 'Opening your books…' })).toBeInTheDocument()
      expect(screen.queryByTestId('where')).toBeNull()
      expect(screen.queryByTestId('sidebar')).toBeNull()
      await act(async () => answer(json(TEST_ME)))
      expect(await screen.findByTestId('where')).toBeInTheDocument()
      expect(screen.queryByText('Opening your books…')).toBeNull()
    })

    it('asks the server who is signed in, once, with their sign-in', async () => {
      const { server } = renderApp()
      await screen.findByTestId('where')
      expect(server.calls('GET /oauth/me')).toHaveLength(1)
      expect(server.requests[0].headers).toMatchObject({ Authorization: 'Bearer test-token' })
    })

    it('signs out and shows the sign-in screen when the server no longer accepts the sign-in', async () => {
      const { router, client } = renderApp({ route: '/ledger', me: failFields({ system: 'Authorization Failed (#002)' }, 401) })
      expect(await screen.findByText('Sign-in screen')).toBeInTheDocument()
      expect(router.state.location.pathname).toBe('/login')
      expect(isSignedIn()).toBe(false)
      expect(window.localStorage.getItem('access_token')).toBeNull()
      expect(client.getQueryCache().getAll().filter((query) => query.state.data !== undefined)).toEqual([])
    })

    it('opens the app when the same person signs in again after that', async () => {
      const { server } = renderApp({ route: '/ledger', me: failFields({ system: 'Authorization Failed (#002)' }, 401) })
      await screen.findByText('Sign-in screen')
      server.on({ 'GET /oauth/me': json(TEST_ME) })
      act(() => signIn({ token: 'new-token', userId: 7, accountId: 1 }))
      expect(await screen.findByTestId('where')).toHaveTextContent('/ledger')
      expect(isSignedIn()).toBe(true)
      expect(server.requests.at(-1)?.headers).toMatchObject({ Authorization: 'Bearer new-token' })
    })

    it('shows what went wrong for any other failure, and stays signed in', async () => {
      const { location } = renderApp({ route: '/ledger', me: fail('The server is being updated.', 503) })
      expect(await screen.findByRole('alert')).toHaveTextContent('The server is being updated.')
      expect(isSignedIn()).toBe(true)
      expect(location()).toBe('/ledger')
      expect(screen.queryByTestId('where')).toBeNull()
    })

    it('opens the app when a retry works', async () => {
      const { user, server } = renderApp({ me: fail('The server is being updated.', 503) })
      await screen.findByRole('alert')
      server.on({ 'GET /oauth/me': json(TEST_ME) })
      await user.click(screen.getByRole('button', { name: 'Try again' }))
      expect(await screen.findByTestId('where')).toBeInTheDocument()
      expect(screen.queryByRole('alert')).toBeNull()
    })

    it('stays on the error when a retry fails again', async () => {
      const { user, server } = renderApp({ me: fail('The server is being updated.', 503) })
      await user.click(await screen.findByRole('button', { name: 'Try again' }))
      await waitFor(() => expect(server.calls('GET /oauth/me')).toHaveLength(2))
      expect(await screen.findByRole('alert')).toHaveTextContent('The server is being updated.')
    })

    it('says so when the server cannot be reached', async () => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
      renderScreen(null, { path: '/__unused', routes: APP })
      expect(await screen.findByRole('alert')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
      expect(isSignedIn()).toBe(true)
    })
  })

  describe('with no business to open', () => {
    it.each<[string, unknown]>([
      ['an empty list', []],
      ['no list at all', null],
    ])('says so for a person with %s, in place of the app', async (_what, accounts) => {
      renderApp({ me: json({ ...TEST_ME, accounts }) })
      expect(await screen.findByText('No business to open')).toBeInTheDocument()
      expect(screen.getByText(/Ask the owner to invite you again, or write to help@skyclerk\.com\./)).toBeInTheDocument()
      expect(screen.queryByTestId('where')).toBeNull()
      expect(screen.queryByTestId('sidebar')).toBeNull()
      expect(screen.queryByTestId('bottom-bar')).toBeNull()
    })

    it('lets them sign out', async () => {
      const { user, router, client } = renderApp({ route: '/ledger', me: json({ ...TEST_ME, accounts: [] }) })
      await user.click(await screen.findByRole('button', { name: 'Sign out' }))
      expect(await screen.findByText('Sign-in screen')).toBeInTheDocument()
      expect(router.state.location.pathname).toBe('/login')
      expect(isSignedIn()).toBe(false)
      expect(client.getQueryCache().getAll()).toHaveLength(0)
    })
  })

  describe('the open business', () => {
    it('draws the screen with the sidebar and the business name', async () => {
      renderApp()
      expect(await screen.findByTestId('where')).toBeInTheDocument()
      expect(screen.getByRole('main')).toContainElement(screen.getByTestId('where'))
      expect(within(screen.getByTestId('sidebar')).getByTestId('account-name')).toHaveTextContent('Hilltop Bakery')
      // The screen names the business too, for a narrow window that has no sidebar.
      expect(within(screen.getByRole('banner')).getByText('Hilltop Bakery')).toBeInTheDocument()
    })

    it('writes money the way the business keeps its books', async () => {
      renderApp({ me: json({ ...TEST_ME, accounts: [SECOND] }) })
      signIn({ token: 'test-token', userId: 7, accountId: 2 })
      expect((await screen.findByTestId('money')).textContent).toBe('1.234,50\u00a0€')
    })

    it('writes money in US dollars for a business that has no currency or locale set', async () => {
      renderApp({ me: json({ ...TEST_ME, accounts: [{ ...TEST_ACCOUNT, currency: '', locale: '' }] }) })
      expect((await screen.findByTestId('money')).textContent).toBe('$1,234.50')
    })

    it('opens the first business when the stored one is not theirs any more, and a starred one is first', async () => {
      signIn({ token: 'test-token', userId: 7, accountId: 404 })
      mockServer({ 'GET /oauth/me': json({ ...TEST_ME, accounts: [TEST_ACCOUNT, { ...SECOND, starred: true }] }) })
      renderScreen(null, { path: '/__unused', routes: APP, signedIn: false })
      expect(await screen.findByTestId('where')).toBeInTheDocument()
      expect(getSession().accountId).toBe(2)
      expect(window.localStorage.getItem('account_id')).toBe('2')
      expect(within(screen.getByTestId('sidebar')).getByTestId('account-switcher')).toHaveTextContent('Second Account GmbH')
    })

    it('opens the first business when none is stored yet, and stays on the screen that was asked for', async () => {
      signIn({ token: 'test-token', userId: 7 })
      mockServer({ 'GET /oauth/me': json(ME_WITH_TWO) })
      const { location } = renderScreen(null, { route: '/ledger/12', path: '/__unused', routes: APP, signedIn: false })
      expect(await screen.findByTestId('where')).toHaveTextContent('/ledger/12')
      expect(getSession().accountId).toBe(1)
      expect(location()).toBe('/ledger/12')
    })
  })

  describe('the first time zone', () => {
    const PROFILE = 'GET /api/v3/1/business-profile'
    const FIRST_ZONE = 'POST /api/v3/1/business-profile/time-zone'
    const unset = profileFixture({ time_zone: 'America/Los_Angeles', time_zone_is_set: false })
    /** The test person in somebody else's business. */
    const guest = json({ ...TEST_ME, accounts: [{ ...TEST_ACCOUNT, owner_id: 99 }] })

    beforeEach(() => {
      vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'America/Denver' } as Intl.ResolvedDateTimeFormatOptions)
    })
    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('is taken from the browser once, when the business has none', async () => {
      const { server, client } = renderApp({ routes: { [PROFILE]: json(unset), [FIRST_ZONE]: json(profileFixture({ time_zone: 'America/Denver' })) } })
      await waitFor(() => expect(server.calls(FIRST_ZONE)).toHaveLength(1))
      expect(server.calls(FIRST_ZONE)[0].body).toEqual({ time_zone: 'America/Denver' })
      await waitFor(() => expect(client.getQueryData(['account', 1, 'business-profile'])).toMatchObject({ time_zone: 'America/Denver', time_zone_is_set: true }))

      // Also when the server still says that there is none, it is not sent again.
      await act(() => client.invalidateQueries({ queryKey: ['account', 1, 'business-profile'] }))
      expect(server.calls(PROFILE)).toHaveLength(2)
      expect(server.calls(FIRST_ZONE)).toHaveLength(1)
    })

    it('is taken from the browser of an admin too', async () => {
      const { server } = renderApp({
        me: guest,
        routes: { [PROFILE]: json(unset), [FIRST_ZONE]: json(profileFixture()), 'GET /api/v3/1/members': json([memberFixture({ role: 'admin' })]) },
      })
      await waitFor(() => expect(server.calls(FIRST_ZONE)).toHaveLength(1))
    })

    it('leaves a time zone that is set alone', async () => {
      const { server } = renderApp()
      await waitFor(() => expect(server.calls(PROFILE)).toHaveLength(1))
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
      expect(server.calls(FIRST_ZONE)).toHaveLength(0)
    })

    it('is never sent for a member, who may not set it', async () => {
      const { server } = renderApp({ me: guest, routes: { [PROFILE]: json(unset), 'GET /api/v3/1/members': json([memberFixture()]) } })
      await waitFor(() => expect(server.calls('GET /api/v3/1/members')).toHaveLength(1))
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
      expect(server.calls(FIRST_ZONE)).toHaveLength(0)
    })

    it('says nothing when it could not be saved', async () => {
      const { server } = renderApp({ routes: { [PROFILE]: json(unset), [FIRST_ZONE]: fail('The server is being updated.', 503) } })
      await waitFor(() => expect(server.calls(FIRST_ZONE)).toHaveLength(1))
      expect(screen.getByTestId('where')).toBeInTheDocument()
      expect(screen.queryByRole('alert')).toBeNull()
    })
  })

  describe('the bottom bar', () => {
    it.each(['/', '/ledger', '/time', '/projects', '/invoices', '/snapclerk', '/more'])('shows on %s, the first screen of a place', async (route) => {
      renderApp({ route })
      await screen.findByTestId('where')
      expect(screen.getByTestId('bottom-bar')).toBeInTheDocument()
    })

    it.each(['/ledger/12', '/reports', '/settings/profile', '/snapclerk/7', '/time/week', '/projects/12', '/invoices/5', '/clients/12'])('is put away on %s, a screen further in', async (route) => {
      renderApp({ route })
      await screen.findByTestId('where')
      expect(screen.queryByTestId('bottom-bar')).toBeNull()
      expect(screen.getByTestId('sidebar')).toBeInTheDocument()
    })

    it('comes and goes as the person moves', async () => {
      const { user } = renderApp({ route: '/more' })
      await screen.findByTestId('where')
      await user.click(within(screen.getByTestId('bottom-bar')).getByRole('link', { name: 'Ledger' }))
      expect(screen.getByTestId('where')).toHaveTextContent('/ledger')
      expect(screen.getByTestId('bottom-bar')).toBeInTheDocument()
    })
  })

  describe('the sheets', () => {
    it('has none open at first', async () => {
      renderApp()
      await screen.findByTestId('where')
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('asks what to add from the bottom bar, then opens the editor for the answer', async () => {
      const { user } = renderApp({ route: '/ledger' })
      await screen.findByTestId('where')
      await user.click(within(screen.getByTestId('bottom-bar')).getByRole('button', { name: 'Add' }))
      const chooser = screen.getByRole('dialog', { name: 'What happened?' })
      await user.click(within(chooser).getByRole('button', { name: 'Add expense' }))
      expect(await screen.findByText('Adding expense')).toBeInTheDocument()
      expect(screen.queryByRole('dialog', { name: 'What happened?' })).toBeNull()
      expect(screen.getAllByRole('dialog')).toHaveLength(1)
    })

    it('closes the chooser without opening anything on Cancel', async () => {
      const { user } = renderApp({ route: '/ledger' })
      await screen.findByTestId('where')
      await user.click(screen.getByTestId('tab-add'))
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('opens the receipt sheet from the chooser', async () => {
      const { user } = renderApp({ route: '/' })
      await screen.findByTestId('where')
      await user.click(screen.getByTestId('tab-add'))
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Snap a receipt' }))
      expect(await screen.findByRole('dialog', { name: 'Receipt sheet' })).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Close receipt' }))
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('opens the editor straight from the sidebar, for income and for an expense', async () => {
      const { user } = renderApp({ route: '/ledger/12' })
      await screen.findByTestId('where')
      const sidebar = within(screen.getByTestId('sidebar'))
      await user.click(sidebar.getByRole('button', { name: 'Add income' }))
      expect(await screen.findByText('Adding income')).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Close editor' }))
      expect(screen.queryByRole('dialog')).toBeNull()
      await user.click(sidebar.getByRole('button', { name: 'Add expense' }))
      expect(await screen.findByText('Adding expense')).toBeInTheDocument()
    })

    it('opens the receipt sheet from the sidebar', async () => {
      const { user } = renderApp()
      await screen.findByTestId('where')
      await user.click(within(screen.getByTestId('sidebar')).getByRole('button', { name: 'Snap a receipt' }))
      expect(await screen.findByRole('dialog', { name: 'Receipt sheet' })).toBeInTheDocument()
    })

    it('opens the editor for an entry when a screen asks for it', async () => {
      const { user } = renderApp({ route: '/ledger' })
      await user.click(await screen.findByRole('button', { name: 'Edit entry 41' }))
      expect(await screen.findByText('Editing entry 41')).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Edit entry 42' }))
      expect(await screen.findByText('Editing entry 42')).toBeInTheDocument()
      expect(screen.queryByText('Editing entry 41')).toBeNull()
    })

    it('stays where it is while a sheet opens and closes', async () => {
      const { user, location } = renderApp({ route: '/ledger?type=income' })
      await user.click(await screen.findByRole('button', { name: 'Edit entry 41' }))
      await user.click(await screen.findByRole('button', { name: 'Close editor' }))
      expect(location()).toBe('/ledger?type=income')
    })
  })

  describe('a switch of business', () => {
    it('shows the other business everywhere and writes money its way', async () => {
      const { user } = renderApp({ route: '/ledger', me: json(ME_WITH_TWO) })
      expect((await screen.findByTestId('money')).textContent).toBe('$1,234.50')
      await user.click(screen.getByTestId('account-switcher'))
      await user.click(screen.getByRole('radio', { name: 'Second Account GmbH' }))
      await waitFor(() => expect(screen.getByTestId('money').textContent).toBe('1.234,50\u00a0€'))
      expect(screen.getByTestId('account-switcher')).toHaveTextContent('Second Account GmbH')
      expect(within(screen.getByRole('banner')).getByText('Second Account GmbH')).toBeInTheDocument()
      expect(getSession().accountId).toBe(2)
    })

    it.each(['/ledger', '/time', '/projects', '/invoices'])('stays on %s, the first screen of a place', async (route) => {
      const { user, location } = renderApp({ route, me: json(ME_WITH_TWO) })
      await user.click(await screen.findByTestId('account-switcher'))
      await user.click(screen.getByRole('radio', { name: 'Second Account GmbH' }))
      await waitFor(() => expect(screen.getByTestId('account-switcher')).toHaveTextContent('Second Account GmbH'))
      expect(location()).toBe(route)
    })

    it('takes Invoices away in a business where the person is a member', async () => {
      const { user } = renderApp({ route: '/time', me: json(ME_WITH_TWO) })
      const sidebar = within(await screen.findByTestId('sidebar'))
      expect(sidebar.getByRole('link', { name: 'Invoices' })).toBeInTheDocument()
      await user.click(screen.getByTestId('account-switcher'))
      await user.click(screen.getByRole('radio', { name: 'Second Account GmbH' }))
      await waitFor(() => expect(sidebar.queryByRole('link', { name: 'Invoices' })).toBeNull())
      expect(sidebar.getByRole('link', { name: 'Time' })).toBeInTheDocument()
    })

    it.each([
      ['/ledger/12', '/ledger'],
      ['/projects/12', '/time'],
      ['/invoices/5', '/invoices'],
      ['/snapclerk/7', '/snapclerk'],
      ['/settings/contacts/5', '/more'],
      ['/clients/12', '/more'],
      ['/reports/income-statement', '/'],
    ])('goes from %s back to %s, since the old screen was about the other business', async (from, to) => {
      const { user, location } = renderApp({ route: from, me: json(ME_WITH_TWO) })
      await user.click(await screen.findByTestId('account-switcher'))
      await user.click(screen.getByRole('radio', { name: 'Second Account GmbH' }))
      await waitFor(() => expect(location()).toBe(to))
      // The address changes one render before the screen does, so wait for the screen too.
      await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(to))
    })

    it('starts the screen again, so nothing typed for the old business stays', async () => {
      const { user } = renderApp({ route: '/ledger', me: json(ME_WITH_TWO) })
      await user.type(await screen.findByLabelText('Draft'), 'Flour for Hilltop')
      await user.click(screen.getByTestId('account-switcher'))
      await user.click(screen.getByRole('radio', { name: 'Second Account GmbH' }))
      await waitFor(() => expect(getSession().accountId).toBe(2))
      await waitFor(() => expect(screen.getByLabelText('Draft')).toHaveValue(''))
    })

    it('closes a sheet that was open for the old business', async () => {
      const { user } = renderApp({ route: '/ledger', me: json(ME_WITH_TWO) })
      await user.click(await screen.findByRole('button', { name: 'Edit entry 41' }))
      expect(await screen.findByText('Editing entry 41')).toBeInTheDocument()
      // Another tab of the same browser switches the business.
      act(() => {
        window.localStorage.setItem('account_id', '2')
        window.dispatchEvent(new StorageEvent('storage', { key: 'account_id', newValue: '2' }))
      })
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(screen.getByTestId('account-switcher')).toHaveTextContent('Second Account GmbH')
    })

    it('does not treat the first business being opened as a switch', async () => {
      signIn({ token: 'test-token', userId: 7 })
      mockServer({ 'GET /oauth/me': json(ME_WITH_TWO) })
      const { location } = renderScreen(null, { route: '/settings/contacts/5', path: '/__unused', routes: APP, signedIn: false })
      await screen.findByTestId('where')
      await waitFor(() => expect(getSession().accountId).toBe(1))
      expect(location()).toBe('/settings/contacts/5')
    })
  })
})
