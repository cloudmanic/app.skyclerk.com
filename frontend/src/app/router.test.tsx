//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, render, screen, waitFor } from '@testing-library/react'
import { matchRoutes, Outlet, type RouteObject } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isSignedIn } from '../lib/session'
import { profileFixture } from '../api/testing'
import { renderScreen, TEST_ME } from '../test/render'
import { fail, json, mockServer } from '../test/server'
import { AppShell, GuestOnly, RequireSignIn } from './AppShell'
import { PublicArea } from './PublicArea'
import { routes, Splash } from './router'

/** The screens anyone can open, signed in or not. */
const OPEN_TO_ALL = ['/reset-password', '/register']

/** The screens that only make sense signed out. */
const GUEST_ONLY = ['/login', '/forgot-password']

/** The screens for a business that has to pay. They are signed-in screens that stand outside the app's frame. */
const PAYWALL = ['/paywall', '/paywall/plans', '/paywall/payment', '/paywall/success']

/** The pages a client of a business opens from a link, without an account. */
const PUBLIC = ['/i/abc']

/** The screens inside the app's frame. */
const IN_THE_APP = [
  '/',
  '/reports',
  '/reports/income-statement',
  '/activity',
  '/ledger',
  '/ledger/12',
  '/ledger/12/edit',
  '/time',
  '/projects',
  '/projects/new',
  '/projects/41/edit',
  '/invoices',
  '/snapclerk',
  '/snapclerk/7',
  '/more',
  '/settings/profile',
  '/settings/password',
  '/settings/business',
  '/settings/time',
  '/settings/account',
  '/settings/users',
  '/settings/users/add',
  '/settings/clients',
  '/settings/clients/new',
  '/settings/clients/5',
  '/clients/5',
  '/settings/tasks',
  '/settings/categories-labels',
  '/settings/billing',
  '/support',
]

/** Returns the routes an address goes through, outermost first, or fails the test when the app has no such address. */
function matched(address: string): RouteObject[] {
  const matches = matchRoutes(routes, address)
  if (!matches) throw new Error(`No route answers ${address}`)
  return matches.map((match) => match.route)
}

/** Says whether an address is wrapped by a guard or frame. */
function isInside(address: string, wrapper: RouteObject['Component']): boolean {
  return matched(address).some((route) => route.Component === wrapper)
}

/**
 * Copies the route table with a named stand-in for every screen, so the table's own rules can run without
 * downloading the screens. A stand-in draws the screens nested in it, as the ledger does.
 */
function withStandIns(table: RouteObject[], parent = ''): RouteObject[] {
  return table.map((route) => {
    const pattern = route.index ? parent || '/' : route.path ? `${parent}/${route.path}` : parent
    const children = route.children ? { children: withStandIns(route.children, pattern) } : {}
    if (!route.lazy) return { ...route, ...children } as RouteObject
    const { lazy: _lazy, ...rest } = route
    const standIn = (
      <>
        <p data-testid="screen">{pattern}</p>
        <Outlet />
      </>
    )
    return { ...rest, ...children, element: standIn } as RouteObject
  })
}

/** Wraps screens in what the app puts around every screen, so a test can try a screen the app does not have. */
function insideRoot(children: RouteObject[]): RouteObject[] {
  const [root] = routes
  return [{ Component: root.Component, ErrorBoundary: root.ErrorBoundary, children }]
}

/** Opens the app's own route table, with stand-in screens, at an address. */
function renderApp(route: string, { signedIn = true, ping = json({ status: 'ok' }) } = {}) {
  const server = mockServer({ 'GET /oauth/me': json(TEST_ME), 'GET /api/v3/1/ping': ping, 'GET /api/v3/1/business-profile': json(profileFixture()) })
  return { ...renderScreen(null, { route, path: '/__unused', routes: withStandIns(routes), signedIn }), server }
}

/** Waits long enough for a redirect or a request that should not happen to happen. */
async function settle() {
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
}

/** Returns the names of the stand-in screens on the page, outermost first. */
function screensShown(): string[] {
  return screen.queryAllByTestId('screen').map((element) => element.textContent ?? '')
}

describe('the route table', () => {
  it.each([...OPEN_TO_ALL, ...GUEST_ONLY, ...PAYWALL, ...PUBLIC, ...IN_THE_APP])('has a screen for %s', (address) => {
    const route = matched(address).at(-1)
    expect(route?.path).not.toBe('*')
    expect(typeof route?.lazy).toBe('function')
  })

  it.each(IN_THE_APP)('puts %s inside the frame, behind the sign-in', (address) => {
    expect(isInside(address, AppShell)).toBe(true)
    expect(isInside(address, RequireSignIn)).toBe(true)
    expect(isInside(address, GuestOnly)).toBe(false)
  })

  it.each(PAYWALL)('puts %s behind the sign-in and outside the frame', (address) => {
    expect(isInside(address, RequireSignIn)).toBe(true)
    expect(isInside(address, AppShell)).toBe(false)
  })

  it.each(GUEST_ONLY)('keeps %s for signed-out visitors', (address) => {
    expect(isInside(address, GuestOnly)).toBe(true)
    expect(isInside(address, RequireSignIn)).toBe(false)
  })

  it.each(OPEN_TO_ALL)('leaves %s open to everyone, since an emailed link may be opened while signed in', (address) => {
    expect(isInside(address, GuestOnly)).toBe(false)
    expect(isInside(address, RequireSignIn)).toBe(false)
  })

  it.each(PUBLIC)('puts %s in the public area, outside everything that is for an account', (address) => {
    const [root] = routes
    expect(isInside(address, PublicArea)).toBe(true)
    // `Root` is what checks in with the server.
    for (const wrapper of [root.Component, RequireSignIn, GuestOnly, AppShell]) expect(isInside(address, wrapper)).toBe(false)
  })

  it('answers an address with a slash at its end', () => {
    expect(matched('/ledger/').at(-1)?.path).toBe('ledger')
    expect(matched('/settings/profile/').at(-1)?.path).toBe('settings/profile')
  })

  it('keeps the form of a contact open when a new one gets its own address', () => {
    expect(matched('/settings/clients/new').at(-1)).toBe(matched('/settings/clients/5').at(-1))
  })

  it('answers any other address with the rule for unknown ones, never with nothing', () => {
    for (const address of ['/nope', '/i', '/i/abc/more', '/timeline', '/ledger/12/edit/more', '/settings/nope', '/paywall/nope', '/login/extra']) {
      expect(matched(address).at(-1)?.path).toBe('*')
    }
  })
})

describe('the app, signed out', () => {
  it.each([...GUEST_ONLY, ...OPEN_TO_ALL])('shows %s', (address) => {
    const { location, server } = renderApp(address, { signedIn: false })
    expect(screensShown()).toEqual([address])
    expect(location()).toBe(address)
    expect(server.requests).toHaveLength(0)
  })

  it.each(PUBLIC)('shows %s without asking for a sign-in', async (address) => {
    const { location, server } = renderApp(address, { signedIn: false })
    await settle()
    expect(screensShown()).toEqual(['/i/:token'])
    expect(location()).toBe(address)
    expect(server.requests).toHaveLength(0)
  })

  it.each([...PAYWALL, ...IN_THE_APP.filter((address) => address !== '/')])('asks for a sign-in on %s and remembers it', (address) => {
    const { location } = renderApp(address, { signedIn: false })
    expect(location()).toBe(`/login?redirect_to=${encodeURIComponent(address)}`)
    expect(screensShown()).toEqual(['/login'])
  })

  it('asks for a sign-in on the first screen', () => {
    const { location } = renderApp('/', { signedIn: false })
    expect(location()).toBe('/login')
  })

  it('asks for a sign-in on an address it does not know, and does not check in with the server', () => {
    const { location, server } = renderApp('/nope?x=1', { signedIn: false })
    expect(location()).toBe('/login?redirect_to=%2Fnope%3Fx%3D1')
    expect(server.requests).toHaveLength(0)
  })

  it('still takes the old address of the forgot-password screen, with what came after the "?"', () => {
    const { location } = renderApp('/forget-password?email=jane%40example.com', { signedIn: false })
    expect(location()).toBe('/forgot-password?email=jane%40example.com')
    expect(screensShown()).toEqual(['/forgot-password'])
  })

  it('still takes the old address of the sign-up screen, with what came after the "?"', () => {
    const { location } = renderApp('/register/index.html?plan=yearly', { signedIn: false })
    expect(location()).toBe('/register?plan=yearly')
    expect(screensShown()).toEqual(['/register'])
  })
})

describe('the public area, signed in', () => {
  it.each([
    ['in good standing', 'ok'],
    ['with a lapsed trial', 'expired'],
    ['with a failed payment', 'delinquent'],
    ['whose sign-in is over', 'logout'],
  ])('shows the page to the owner of a business %s, and never checks in with the server', async (_what, status) => {
    const { location, server } = renderApp('/i/abc', { ping: json({ status }) })
    await settle()
    expect(screensShown()).toEqual(['/i/:token'])
    expect(location()).toBe('/i/abc')
    expect(screen.queryByTestId('sidebar')).toBeNull()
    expect(screen.queryByTestId('bottom-bar')).toBeNull()
    expect(server.requests).toHaveLength(0)
    expect(isSignedIn()).toBe(true)
  })

  it('shows a reload message in place of a page that cannot be drawn', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    /** A page that fails while it is drawn. */
    function Broken(): never {
      throw new Error('Cannot read properties of undefined')
    }
    const area = routes.find((route) => route.Component === PublicArea)
    renderScreen(null, { route: '/broken', path: '/__unused', routes: [{ ...area, children: [{ path: 'broken', Component: Broken }] } as RouteObject], signedIn: false })
    expect(await screen.findByText('That did not work')).toBeInTheDocument()
  })
})

describe('the app, signed in', () => {
  it.each([
    ['/settings/contacts', '/settings/clients?tab=everyone', '/settings/clients'],
    ['/settings/contacts?search=acme%20st', '/settings/clients?tab=everyone&search=acme%20st', '/settings/clients'],
    ['/settings/contacts/new', '/settings/clients/new', '/settings/clients/:id'],
    ['/settings/contacts/new?from=mail', '/settings/clients/new?from=mail', '/settings/clients/:id'],
    ['/settings/contacts/12', '/settings/clients/12', '/settings/clients/:id'],
    ['/settings/contacts/12?x=1&y=2', '/settings/clients/12?x=1&y=2', '/settings/clients/:id'],
    ['/projects/41', '/projects/41/edit', '/projects/:id/edit'],
  ])('sends the address %s to %s', async (from, to, shown) => {
    const { location, router } = renderApp(from)
    await waitFor(() => expect(location()).toBe(to))
    expect(router.state.historyAction).toBe('REPLACE')
    await waitFor(() => expect(screensShown()).toEqual([shown]))
  })

  it.each(IN_THE_APP.filter((address) => !/^\/(ledger|snapclerk)\/./.test(address)))('shows %s inside the frame', async (address) => {
    const { location } = renderApp(address)
    await waitFor(() => expect(screensShown()).toHaveLength(1))
    expect(location()).toBe(address)
    expect(screen.getByTestId('sidebar')).toBeInTheDocument()
    expect(screen.getByRole('main')).toContainElement(screen.getByTestId('screen'))
  })

  it.each([
    ['/ledger/12', ['/ledger', '/ledger/:id']],
    ['/ledger/12/edit', ['/ledger', '/ledger/:id/edit']],
    ['/snapclerk/7', ['/snapclerk', '/snapclerk/:id']],
  ])('draws %s inside the list it belongs to', async (address, shown) => {
    renderApp(address)
    await waitFor(() => expect(screensShown()).toEqual(shown))
  })

  it.each(PAYWALL)('shows %s without the frame', async (address) => {
    const { location, server } = renderApp(address, { ping: json({ status: 'expired' }) })
    expect(screensShown()).toEqual([address])
    await waitFor(() => expect(server.calls('GET /api/v3/1/ping')).toHaveLength(1))
    expect(location()).toBe(address)
    expect(screen.queryByTestId('sidebar')).toBeNull()
    expect(server.calls('GET /oauth/me')).toHaveLength(0)
  })

  it.each(GUEST_ONLY)('goes from %s to the app', async (address) => {
    const { location } = renderApp(address)
    await waitFor(() => expect(screensShown()).toEqual(['/']))
    expect(location()).toBe('/')
  })

  it('goes from the sign-in screen to the page that was first asked for', async () => {
    const { location } = renderApp('/login?redirect_to=%2Fsettings%2Fbilling')
    await waitFor(() => expect(screensShown()).toEqual(['/settings/billing']))
    expect(location()).toBe('/settings/billing')
  })

  it.each(OPEN_TO_ALL)('still shows %s', (address) => {
    const { location } = renderApp(address)
    expect(screensShown()).toEqual([address])
    expect(location()).toBe(address)
  })

  it.each([
    ['/dashboard/graphs', '/reports'],
    ['/dashboard/graphs?range=year', '/reports?range=year'],
    ['/dashboard/reports', '/reports/income-statement'],
    ['/dashboard/reports?start=2026-01-01&end=2026-03-31', '/reports/income-statement?start=2026-01-01&end=2026-03-31'],
    ['/settings', '/more'],
    ['/settings/', '/more'],
  ])('sends the old address %s to %s', async (from, to) => {
    const { location } = renderApp(from)
    await waitFor(() => expect(location()).toBe(to))
    await waitFor(() => expect(screensShown()).toEqual([to.split('?')[0]]))
  })

  it('goes through the old forgot-password address to the app, since they are signed in', async () => {
    const { location } = renderApp('/forget-password')
    await waitFor(() => expect(location()).toBe('/'))
  })

  it.each(['/nope', '/dashboard', '/settings/nope', '/ledger/12/edit/more', '/index.html'])('sends %s, which is no address of the app, to the first screen', async (address) => {
    const { location } = renderApp(address)
    await waitFor(() => expect(location()).toBe('/'))
    await waitFor(() => expect(screensShown()).toEqual(['/']))
  })

  it('replaces an old address in the history, so Back does not bounce', async () => {
    const { router, location } = renderApp('/dashboard/graphs')
    await waitFor(() => expect(location()).toBe('/reports'))
    expect(router.state.historyAction).toBe('REPLACE')
  })

  it('checks in with the server from any screen, and shows the paywall to a business that has to pay', async () => {
    const { location } = renderApp('/settings/clients', { ping: json({ status: 'delinquent' }) })
    await waitFor(() => expect(location()).toBe('/paywall'))
    expect(screensShown()).toEqual(['/paywall'])
    expect(screen.queryByTestId('sidebar')).toBeNull()
    expect(isSignedIn()).toBe(true)
  })

  it('shows the sign-in screen when the check-in says the sign-in is over', async () => {
    renderApp('/ledger', { ping: fail('Unauthorized', 401) })
    await waitFor(() => expect(screensShown()).toEqual(['/login']))
    expect(isSignedIn()).toBe(false)
  })

  it('shows a reload message in place of a screen that cannot be drawn', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    /** A screen that fails while it is drawn. */
    function Broken(): never {
      throw new Error('Cannot read properties of undefined')
    }
    mockServer({ 'GET /api/v3/1/ping': json({ status: 'ok' }) })
    renderScreen(null, { route: '/broken', path: '/__unused', routes: insideRoot([{ path: 'broken', Component: Broken }]) })
    expect(await screen.findByText('That did not work')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument()
  })

  it('says a new version is out when a screen cannot be downloaded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    /** Fails the way a browser does when the file of a screen is gone from the server. */
    const lazy = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module: https://app.example.test/assets/LedgerScreen-abc123.js'))
    mockServer({ 'GET /api/v3/1/ping': json({ status: 'ok' }) })
    const { router } = renderScreen(<p>Start</p>, { route: '/start', routes: insideRoot([{ path: 'gone', lazy }]) })
    await router.navigate('/gone')
    expect(await screen.findByText('New version')).toBeInTheDocument()
  })
})

describe('the real screens', () => {
  it('downloads a screen when its address is first opened, and shows that it is loading until then', async () => {
    const { router } = renderScreen(null, { route: '/login', path: '/__unused', routes, signedIn: false })
    expect(router.state.initialized).toBe(false)
    expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Loading…' })).toBeNull()
  })

  it.each([
    ['/forgot-password', 'Forgot password'],
    ['/reset-password', 'Reset password'],
  ])('downloads the screen for %s when the app moves there', async (address, title) => {
    const { router } = renderScreen(null, { route: '/login', path: '/__unused', routes, signedIn: false })
    await screen.findByRole('heading', { level: 1, name: 'Sign in' })
    await act(() => router.navigate(address))
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1, name: 'Sign in' })).toBeNull()
  })

  it.each([
    ['a client', false],
    ['the owner of a business', true],
  ])('draws the real public page for %s and asks the server for nothing', async (_who, signedIn) => {
    const server = mockServer()
    const { location } = renderScreen(null, { route: '/i/abc', path: '/__unused', routes, signedIn })
    expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 1, name: 'Nothing to see yet.' })).toBeInTheDocument()
    await settle()
    expect(location()).toBe('/i/abc')
    expect(server.requests).toHaveLength(0)
  })

  it.each([
    ['/time', 'Time', 'No time yet'],
    ['/projects', 'Projects', 'No projects yet'],
    ['/invoices', 'Invoices', 'No invoices yet'],
  ])('draws the real screen for %s, and asks the server for nothing of its own', async (address, title, empty) => {
    const server = mockServer({ 'GET /oauth/me': json(TEST_ME), 'GET /api/v3/1/ping': json({ status: 'ok' }), 'GET /api/v3/1/business-profile': json(profileFixture()) })
    renderScreen(null, { route: address, path: '/__unused', routes })
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: empty })).toBeInTheDocument()
    await settle()
    expect([...new Set(server.requests.map((request) => request.path))].sort()).toEqual(['/api/v3/1/business-profile', '/api/v3/1/ping', '/oauth/me'])
  })

  it('draws a real signed-in screen inside the frame', async () => {
    mockServer({ 'GET /oauth/me': json(TEST_ME), 'GET /api/v3/1/ping': json({ status: 'ok' }) })
    const { location } = renderScreen(null, { route: '/support', path: '/__unused', routes })
    const heading = await screen.findByRole('heading', { level: 1, name: 'Help & support' })
    expect(screen.getByRole('main')).toContainElement(heading)
    expect(screen.getByTestId('sidebar')).toBeInTheDocument()
    expect(location()).toBe('/support')
  })
})

describe('Splash', () => {
  it('says the app is loading', () => {
    render(<Splash />)
    expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument()
  })
})

// These stay last in the file: reading the setting again loads every module a second time, and a screen drawn after
// that would not share its context with the app around it.
describe('the design parts', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  /** Returns the route patterns an address goes through in a build with the given setting. */
  async function patterns(setting: string) {
    vi.stubEnv('VITE_PARTS_SHEET', setting)
    vi.resetModules()
    const { routes: built } = await import('./router')
    return matchRoutes(built, '/parts')?.map((match) => match.route.path)
  }

  it('have a page in the sandbox of a pull request', async () => {
    expect(await patterns('true')).toContain('parts')
  })

  it('have no page anywhere else', async () => {
    expect(await patterns('')).not.toContain('parts')
  })
})
