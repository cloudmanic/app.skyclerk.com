//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, type RenderResult } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { createMemoryRouter, RouterProvider, useLocation, type RouteObject } from 'react-router'
import type { Account, Me } from '../api/types'
import { ShellContext, type Shell } from '../app/shell-context'
import { OverlayProvider } from '../design/overlays'
import { MoneyFormatContext, type MoneyFormat } from '../lib/money'
import { signIn } from '../lib/session'

/** A business to use in tests. */
export const TEST_ACCOUNT: Account = { id: 1, name: 'Hilltop Bakery', owner_id: 7, locale: 'en-US', currency: 'USD', starred: false }

/** A signed-in person to use in tests. They own the test business. */
export const TEST_ME: Me = { id: 7, first_name: 'Jane', last_name: 'Baker', email: 'jane@example.com', accounts: [TEST_ACCOUNT] }

/**
 * Signs the test person in, as if they had used the sign-in screen. The server calls then go to
 * `/api/v3/1/...`.
 */
export function signInForTest(accountId: number | null = TEST_ACCOUNT.id) {
  signIn({ token: 'test-token', userId: TEST_ME.id, email: TEST_ME.email, accountId })
}

interface RenderOptions {
  /** The address the app is at when the test starts. */
  route?: string
  /** The route pattern the screen is mounted on, such as `/ledger/:id`. Defaults to the address without its query. */
  path?: string
  /** Other addresses the screen may go to. Each draws its own path as text, so a test can check where it went. */
  routes?: RouteObject[]
  /** Set to false to draw the screen signed out. */
  signedIn?: boolean
  /** The app frame's actions, to check that a screen asks for a sheet. */
  shell?: Partial<Shell>
  money?: MoneyFormat
}

/** What `renderScreen` gives back. */
export interface Rendered extends RenderResult {
  user: UserEvent
  client: QueryClient
  router: ReturnType<typeof createMemoryRouter>
  /** The address the app is at now, with its query. */
  location: () => string
}

/** Draws the address it is at, so a test can see where a screen sent the user. */
function Landed() {
  const { pathname, search } = useLocation()
  return <p data-testid="landed">{pathname + search}</p>
}

const idleShell: Shell = { sheet: null, openAddChooser() {}, addEntry() {}, editEntry() {}, snapReceipt() {}, closeSheet() {} }

/**
 * Draws a screen the way the app does: inside a router, with the data cache, the dialogs and a money format.
 * Any address the screen goes to that the test did not describe shows that address as text.
 */
export function renderScreen(ui: ReactNode, { route = '/', path, routes = [], signedIn = true, shell, money }: RenderOptions = {}): Rendered {
  if (signedIn) signInForTest()
  // Tests must not wait on retries or share loaded data.
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } } })
  const router = createMemoryRouter([{ path: path ?? route.split('?')[0], element: ui }, ...routes, { path: '*', element: <Landed /> }], { initialEntries: [route] })
  const result = render(
    <QueryClientProvider client={client}>
      <OverlayProvider>
        <ShellContext.Provider value={{ ...idleShell, ...shell }}>
          <MoneyFormatContext.Provider value={money ?? { currency: 'USD', locale: 'en-US' }}>
            <RouterProvider router={router} />
          </MoneyFormatContext.Provider>
        </ShellContext.Provider>
      </OverlayProvider>
    </QueryClientProvider>,
  )
  return { ...result, user: userEvent.setup(), client, router, location: () => router.state.location.pathname + router.state.location.search }
}
