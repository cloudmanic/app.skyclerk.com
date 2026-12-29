//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useQueryClient } from '@tanstack/react-query'
import { useEffect, type FormEvent, type ReactNode } from 'react'
import { useNavigate, type To } from 'react-router'
import { logout, switchAccount, useAccount, useMe } from '../../api/core'
import { Pill } from '../../design/buttons'
import { Screen, ScreenEnvProvider } from '../../design/screen'
import { EmptyState, ErrorState, LoadingState } from '../../design/states'
import { ApiError, errorMessage } from '../../lib/api'
import { config } from '../../lib/config'
import { decodeEntities } from '../../lib/text'
import { WaysOut } from './WaysOut'

interface PaywallLayoutProps {
  /** The plain name of the screen, for the browser tab. */
  title: string
  /** The sentence in the hero. */
  headline: ReactNode
  /** What stands in the hero under the headline. */
  hero?: ReactNode
  /** Where Back goes. Without it the hero names the business. */
  back?: To
  backLabel?: string
  /** The buttons at the foot of the screen. A button of type `submit` sends the form. */
  bottom?: ReactNode
  /** Runs when the form is sent. Give it only on a screen with a form. */
  onSubmit?: () => void
  /** Leaves out the ways to sign out, switch or close the account, where nobody is held up. */
  noWaysOut?: boolean
  children: ReactNode
}

/**
 * Centres what a paywall screen shows before the business is known.
 */
function Waiting({ children }: { children: ReactNode }) {
  return <div className="flex min-h-dvh items-center justify-center p-6">{children}</div>
}

/**
 * The frame of the paywall screens. They stand outside the app, with no sidebar and no bottom bar, so the
 * frame loads the signed-in person itself and always offers a way out.
 */
export function PaywallLayout({ title, headline, hero, back, backLabel, bottom, onSubmit, noWaysOut, children }: PaywallLayoutProps) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const meQuery = useMe()
  const { me, account, accounts } = useAccount()
  const refused = meQuery.error instanceof ApiError && meQuery.error.status === 401

  // A stored business the person cannot open is replaced by their first one, as the app itself does.
  useEffect(() => {
    if (me && !account && accounts.length > 0) switchAccount(accounts[0].id)
  }, [me, account, accounts])

  // The server no longer accepts this sign-in.
  useEffect(() => {
    if (!refused) return
    logout(client)
    void navigate('/login', { replace: true })
  }, [refused, client, navigate])

  /** Signs out and shows the sign-in screen. */
  function signOutNow() {
    logout(client)
    void navigate('/login', { replace: true })
  }

  /** Keeps the browser from reloading the page, then hands over to the screen. */
  function submit(event: FormEvent) {
    event.preventDefault()
    onSubmit?.()
  }

  if (!me) {
    if (meQuery.isError && !refused) {
      return (
        <Waiting>
          <ErrorState message={errorMessage(meQuery.error)} onRetry={() => void meQuery.refetch()} />
        </Waiting>
      )
    }
    return (
      <Waiting>
        <LoadingState text="Opening your account…" />
      </Waiting>
    )
  }

  if (!account) {
    if (accounts.length > 0) return null
    return (
      <Waiting>
        <EmptyState title="No business to open" message={`Your sign-in is not part of any Skyclerk account. Ask the owner to invite you again, or write to ${config.supportEmail}.`}>
          <Pill onClick={signOutNow} data-testid="paywall-sign-out">
            Sign out
          </Pill>
        </EmptyState>
      </Waiting>
    )
  }

  const page = (
    <ScreenEnvProvider businessName={decodeEntities(account.name)} namesAlways>
      <Screen title={title} headline={headline} hero={hero} width="regular" placement="side" back={back} backLabel={backLabel} bottom={bottom}>
        {children}
        {!noWaysOut && <WaysOut />}
      </Screen>
    </ScreenEnvProvider>
  )
  // The form goes around the whole screen because the button that sends it sits at the foot, outside the fields.
  return onSubmit ? (
    <form onSubmit={submit} noValidate>
      {page}
    </form>
  ) : (
    page
  )
}
