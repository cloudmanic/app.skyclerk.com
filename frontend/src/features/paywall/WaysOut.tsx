//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { deleteAccount } from '../../api/account'
import { logout, switchAccount, useAccount, useRefreshMe } from '../../api/core'
import { serverLogout } from '../../api/me'
import { Pill, TextButton } from '../../design/buttons'
import { SectionLabel } from '../../design/groups'
import { useOverlay } from '../../design/overlays'
import { FormError } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { config } from '../../lib/config'
import { getSession } from '../../lib/session'
import { decodeEntities } from '../../lib/text'

/**
 * The ways out of the paywall for someone who will not pay now: sign out, open another business, or close
 * this one for good. Nobody may be left on the paywall with no way to leave it.
 */
export function WaysOut() {
  const client = useQueryClient()
  const navigate = useNavigate()
  const overlay = useOverlay()
  const refreshMe = useRefreshMe()
  const { me, account, accounts, isOwner } = useAccount()
  const [problem, setProblem] = useState('')
  const others = accounts.filter((item) => item.id !== account?.id)
  const name = decodeEntities(account?.name) || 'this account'

  /** Signs out here and on the server, and shows the sign-in screen. */
  function signOut() {
    const { token } = getSession()
    logout(client)
    void serverLogout(token)
    void navigate('/login', { replace: true })
  }

  /** Opens another of the person's businesses. The server says again when payment is due there too. */
  async function switchTo() {
    const picked = await overlay.pickOne({
      title: 'Switch account',
      options: others.map((item) => ({ value: item.id, label: decodeEntities(item.name), detail: item.owner_id === me?.id ? 'Owner' : 'Member' })),
    })
    if (picked === undefined) return
    switchAccount(picked)
    void navigate('/', { replace: true })
  }

  /** Deletes the business after asking, then opens one that is left or signs out. */
  async function closeAccount() {
    setProblem('')
    const sure = await overlay.confirm({
      title: 'Close this account?',
      message: `Are you sure you want to delete ${name}? All of its data will be lost forever.`,
      confirm: 'Delete',
      cancel: 'Keep it',
      danger: true,
    })
    if (!sure) return
    try {
      const left = await overlay.busy('Closing your account…', deleteAccount())
      overlay.toast('Your account was successfully deleted.')
      if (left.length > 0) {
        switchAccount(left[0].id)
        void refreshMe()
        void navigate('/', { replace: true })
      } else {
        // The server deleted this sign-in together with the person's last business.
        logout(client)
        void navigate('/login', { replace: true })
      }
    } catch (error) {
      setProblem(errorMessage(error, 'We could not close the account. Please try again.'))
    }
  }

  return (
    <section className="flex flex-col gap-2.5" aria-label="Not for you?" data-testid="ways-out">
      <SectionLabel>Not for you?</SectionLabel>
      <p className="t-small text-ink2">
        {isOwner ? 'Sign out and come back later, or close this account and delete its data.' : 'Sign out and come back later.'} If you have any questions, write to{' '}
        <a href={`mailto:${config.supportEmail}`} className="font-semibold text-pen hover:opacity-70">
          {config.supportEmail}
        </a>
        .
      </p>
      <div className="flex flex-wrap gap-2.5">
        <Pill onClick={signOut} data-testid="paywall-sign-out">
          Sign out
        </Pill>
        {isOwner && (
          <Pill variant="danger" onClick={() => void closeAccount()} data-testid="paywall-close-account">
            Close this account
          </Pill>
        )}
      </div>
      <FormError>{problem}</FormError>
      {others.length > 0 && (
        <TextButton arrow onClick={() => void switchTo()} data-testid="paywall-switch" className="self-start">
          Switch to another account
        </TextButton>
      )}
    </section>
  )
}
