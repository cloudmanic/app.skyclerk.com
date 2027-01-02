//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router'
import { setFirstTimeZone, useBusinessProfile, useKeepBusinessProfile } from '../api/business-profile'
import { logout, useAccount, useMe } from '../api/core'
import { useRole } from '../api/members'
import { Pill } from '../design/buttons'
import { ScreenEnvProvider } from '../design/screen'
import { EmptyState, ErrorState, LoadingState } from '../design/states'
import { ApiError, errorMessage } from '../lib/api'
import { MoneyFormatContext } from '../lib/money'
import { safeRedirect } from '../lib/redirect'
import { isSignedIn, setAccountId, signedOutByChoice, useSession } from '../lib/session'
import { browserTimeZone } from '../lib/timezones'
import { AddChooser } from './AddChooser'
import { BottomBar } from './BottomBar'
import { isPlaceRoot, PLACES, placeOf } from './places'
import { ShellContext, type Shell, type ShellSheet } from './shell-context'
import { Sidebar } from './Sidebar'

// The sheets are big and most visits never open one, so each loads when it is first opened.
const EntryEditorSheet = lazy(() => import('../features/ledger/EntryEditorSheet').then((module) => ({ default: module.EntryEditorSheet })))
const SnapReceiptSheet = lazy(() => import('../features/snapclerk/SnapReceiptSheet').then((module) => ({ default: module.SnapReceiptSheet })))

/**
 * Sends anyone who is not signed in to the sign-in screen, and remembers where they were going.
 */
export function RequireSignIn() {
  const session = useSession()
  const location = useLocation()
  if (!isSignedIn(session)) {
    const target = location.pathname + location.search
    const plain = target === '/' || signedOutByChoice()
    return <Navigate to={plain ? '/login' : `/login?redirect_to=${encodeURIComponent(target)}`} replace />
  }
  return <Outlet />
}

/**
 * Sends anyone who is already signed in to the app, or to the page they first asked for. It wraps the
 * screens that only make sense signed out, so it is also what moves a person on the moment they sign in.
 */
export function GuestOnly() {
  const session = useSession()
  const [params] = useSearchParams()
  if (isSignedIn(session)) return <Navigate to={safeRedirect(params.get('redirect_to'))} replace />
  return <Outlet />
}

/**
 * Gives a business without a time zone the one of this browser. The server works out which day is today from
 * it, and most people never open the screen where it can be set.
 */
function useFirstTimeZone() {
  const { account } = useAccount()
  const { canManage } = useRole()
  const { data: profile } = useBusinessProfile({ enabled: canManage })
  const keep = useKeepBusinessProfile()
  const asked = useRef(new Set<number>())
  const isUnset = profile?.time_zone_is_set === false
  const accountId = account?.id

  useEffect(() => {
    const zone = browserTimeZone()
    if (!accountId || !canManage || !isUnset || !zone || asked.current.has(accountId)) return
    asked.current.add(accountId)
    // Nobody asked for this, so a failure stays quiet. The next visit tries again.
    keep(setFirstTimeZone(zone)).catch(() => undefined)
  }, [accountId, canManage, isUnset, keep])
}

/**
 * The frame around every signed-in screen: the sidebar on a wide screen, the bottom bar on a narrow one,
 * and the sheets that add and edit entries.
 */
export function AppShell() {
  const session = useSession()
  const client = useQueryClient()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const meQuery = useMe()
  const { me, account, accounts } = useAccount()
  useFirstTimeZone()
  const [sheet, setSheet] = useState<ShellSheet | null>(null)

  const shell = useMemo<Shell>(
    () => ({
      sheet,
      openAddChooser: () => setSheet({ kind: 'add-chooser' }),
      addEntry: (type) => setSheet({ kind: 'entry-editor', mode: { kind: 'add', type } }),
      editEntry: (id) => setSheet({ kind: 'entry-editor', mode: { kind: 'edit', id } }),
      snapReceipt: () => setSheet({ kind: 'snap-receipt' }),
      closeSheet: () => setSheet(null),
    }),
    [sheet],
  )

  // A stored business the person cannot open (removed from it, or none stored yet) is replaced by their first one.
  useEffect(() => {
    if (me && !account && accounts.length > 0) setAccountId(accounts[0].id)
  }, [me, account, accounts])

  // After a switch of business, a screen about one entry or contact of the old business has nothing to show,
  // so the app goes back to the first screen of the place it was in.
  const lastAccount = useRef(session.accountId)
  useEffect(() => {
    if (lastAccount.current === session.accountId) return
    const switched = lastAccount.current !== null && session.accountId !== null
    lastAccount.current = session.accountId
    if (!switched) return
    setSheet(null)
    if (!isPlaceRoot(pathname)) void navigate(PLACES.find((place) => place.id === placeOf(pathname))?.to ?? '/', { replace: true })
  }, [session.accountId, pathname, navigate])

  /** Signs out and shows the sign-in screen. */
  function signOutNow() {
    logout(client)
    void navigate('/login', { replace: true })
  }

  if (meQuery.isError && !me) {
    // The server no longer accepts this sign-in.
    if (meQuery.error instanceof ApiError && meQuery.error.status === 401) {
      logout(client, { expired: true })
      return <Navigate to="/login" replace />
    }
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <ErrorState message={errorMessage(meQuery.error)} onRetry={() => void meQuery.refetch()} />
      </div>
    )
  }

  if (!me) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <LoadingState text="Opening your books…" />
      </div>
    )
  }

  if (!account) {
    if (accounts.length > 0) return null
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <EmptyState title="No business to open" message="Your sign-in is not part of any Skyclerk account. Ask the owner to invite you again, or write to help@skyclerk.com.">
          <Pill onClick={signOutNow}>Sign out</Pill>
        </EmptyState>
      </div>
    )
  }

  const showsBar = isPlaceRoot(pathname)

  return (
    <ShellContext.Provider value={shell}>
      <MoneyFormatContext.Provider value={{ currency: account.currency || 'USD', locale: account.locale || 'en-US' }}>
        <ScreenEnvProvider businessName={account.name}>
          <div className="shell" data-bar={showsBar ? '' : undefined}>
            <Sidebar className="no-print fixed inset-y-0 left-0 z-20 hidden overflow-y-auto lg:flex" />
            {/* The key makes every screen start again for another business, so nothing of the old one stays on screen. */}
            <main key={account.id} className="min-h-dvh pb-(--bar-h) lg:pl-[232px]">
              <Outlet />
            </main>
            {showsBar && <BottomBar className="fixed inset-x-0 bottom-0 z-20 lg:hidden" />}
          </div>
          {sheet?.kind === 'add-chooser' && <AddChooser />}
          <Suspense fallback={null}>
            {sheet?.kind === 'entry-editor' && <EntryEditorSheet key={JSON.stringify(sheet.mode)} mode={sheet.mode} onClose={shell.closeSheet} />}
            {sheet?.kind === 'snap-receipt' && <SnapReceiptSheet onClose={shell.closeSheet} />}
          </Suspense>
        </ScreenEnvProvider>
      </MoneyFormatContext.Provider>
    </ShellContext.Provider>
  )
}
