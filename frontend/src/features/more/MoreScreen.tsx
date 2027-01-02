//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useQueryClient } from '@tanstack/react-query'
import { Building2, ChartColumn, Clock, Contact, CreditCard, FileSliders, FileText, Hand, History, ListChecks, Lock, LogOut, MessageCircle, ScrollText, Star, Store, Tag, Timer, User, Users } from 'lucide-react'
import { useNavigate } from 'react-router'
import { version } from '../../../package.json'
import { useBilling } from '../../api/billing'
import { logout, splitByStar, switchAccount, useAccount } from '../../api/core'
import { serverLogout } from '../../api/me'
import { useRole } from '../../api/members'
import type { Account } from '../../api/types'
import { Pill, pillClass } from '../../design/buttons'
import { AddRow, Columns, RowGroup } from '../../design/groups'
import { useOverlay } from '../../design/overlays'
import { HandNote, Marked, PenSign } from '../../design/pen'
import { NavRow } from '../../design/rows'
import { Screen } from '../../design/screen'
import { cx } from '../../lib/cx'
import { getSession } from '../../lib/session'
import { useAddAccount, useStarAccount } from './accountActions'
import { summarizeBilling } from './billingSummary'
import { LinkRow, listName } from './parts'

/** The pages on skyclerk.com the app links to. */
export const LINKS = {
  help: 'https://skyclerk.com/support',
  terms: 'https://skyclerk.com/terms-of-service',
  privacy: 'https://skyclerk.com/privacy-policy',
  refunds: 'https://skyclerk.com/refunds',
  blog: 'https://skyclerk.com/blog',
  twitter: 'https://twitter.com/skyclerk',
  facebook: 'https://www.facebook.com/skyclerk',
}

const ICON = { size: 20, strokeWidth: 2.3, 'aria-hidden': true } as const

/**
 * The last place: who is signed in, the accounts, every settings screen, help and the way out.
 */
export function MoreScreen() {
  const { me, account, accounts, isOwner } = useAccount()
  const { canManage } = useRole()
  const overlay = useOverlay()
  const client = useQueryClient()
  const navigate = useNavigate()
  const addAccount = useAddAccount()
  const starAccount = useStarAccount()
  // Only the owner sees the subscription, so nobody else asks for it.
  const billing = useBilling({ enabled: isOwner })
  const several = accounts.length > 1
  const { starred, others } = splitByStar(accounts)
  const addRow = isOwner && <AddRow title="Add account" onClick={() => void addAccount()} testId="add-account" />

  /** Opens another account and says which one it is. */
  function open(other: Account) {
    if (other.id === account?.id) return
    overlay.toast(`${other.name} is open.`)
    switchAccount(other.id)
  }

  /** Draws the rows of some of the person's accounts. */
  function rows(list: Account[]) {
    return list.map((item) => (
      <AccountRow key={item.id} account={item} isOpen={item.id === account?.id} isOwned={item.owner_id === me?.id} onOpen={() => open(item)} onStar={() => void starAccount(item)} />
    ))
  }

  /** Signs out after asking, here and on the server. */
  async function signOut() {
    const sure = await overlay.confirm({ title: 'Sign out?', message: 'You will need your email and password to sign in again.', confirm: 'Sign out' })
    if (!sure) return
    const { token } = getSession()
    logout(client)
    void serverLogout(token)
    void navigate('/login', { replace: true })
  }

  return (
    <Screen title="More" headline="Everything else." width="wide" hero={<MorePerson name={listName(me)} email={me?.email ?? ''} marksOwner={!several && isOwner} />}>
      {/* The sidebar of a wide window already has both, and the bar of a phone has no room for them. */}
      <RowGroup title="Your work" className="lg:hidden">
        <NavRow title="Time" subtitle="Hours and timers" icon={<Clock {...ICON} />} to="/time" />
        {canManage && <NavRow title="Invoices" subtitle="What you are owed" icon={<FileText {...ICON} />} to="/invoices" />}
      </RowGroup>
      {several && starred.length > 0 && (
        <RowGroup title="Starred accounts">
          {rows(starred)}
          {others.length === 0 && addRow}
        </RowGroup>
      )}
      {several && others.length > 0 && (
        <RowGroup title={starred.length > 0 ? 'Other accounts' : 'Your accounts'}>
          {rows(others)}
          {addRow}
        </RowGroup>
      )}
      <Columns>
        <div className="flex flex-col gap-[26px]">
          <RowGroup title="You">
            <NavRow title="Profile" subtitle="Your name and email" icon={<User {...ICON} />} to="/settings/profile" />
            <NavRow title="Password" icon={<Lock {...ICON} />} to="/settings/password" />
          </RowGroup>
          <RowGroup title="Your business">
            <NavRow title="Business profile" subtitle="What prints on your invoices" icon={<Store {...ICON} />} to="/settings/business" />
            {canManage && <NavRow title="Invoice settings" subtitle="Numbers, terms, taxes and the look" icon={<FileSliders {...ICON} />} to="/settings/invoices" />}
            <NavRow title="Time settings" subtitle="How hours look, and how they round" icon={<Timer {...ICON} />} to="/settings/time" />
            <NavRow title="Account settings" subtitle="Name, currency and owner" icon={<Building2 {...ICON} />} to="/settings/account" />
            {canManage && <NavRow title="People" subtitle="Roles and hourly rates" icon={<Users {...ICON} />} to="/settings/users" />}
            {isOwner && <NavRow title="Billing" icon={<CreditCard {...ICON} />} value={billing.data ? summarizeBilling(billing.data).shortStatus : undefined} to="/settings/billing" />}
            {isOwner && !several && <AddRow title="Add account" onClick={() => void addAccount()} testId="add-account" />}
          </RowGroup>
          <RowGroup title="Your books">
            {canManage && <NavRow title="Clients & contacts" subtitle="Who you bill and who you pay" icon={<Contact {...ICON} />} to="/settings/clients" />}
            {canManage && <NavRow title="Tasks" subtitle="The kinds of work you do" icon={<ListChecks {...ICON} />} to="/settings/tasks" />}
            <NavRow title="Categories & labels" subtitle="How your entries are sorted" icon={<Tag {...ICON} />} to="/settings/categories-labels" />
          </RowGroup>
        </div>
        <div className="flex flex-col gap-[26px]">
          <RowGroup title="Your numbers">
            <NavRow title="Reports" subtitle="Where the money went" icon={<ChartColumn {...ICON} />} to="/reports" />
            <NavRow title="Income statement" subtitle="What came in and what went out" icon={<ScrollText {...ICON} />} to="/reports/income-statement" />
            <NavRow title="Activity" subtitle="Who did what, and when" icon={<History {...ICON} />} to="/activity" />
          </RowGroup>
          <RowGroup title="Help">
            <NavRow title="Help & support" subtitle="Write to us, or read the guides" icon={<MessageCircle {...ICON} />} to="/support" />
            <LinkRow title="Terms of service" icon={<FileText {...ICON} />} href={LINKS.terms} />
            <LinkRow title="Privacy policy" icon={<Hand {...ICON} />} href={LINKS.privacy} />
          </RowGroup>
        </div>
      </Columns>
      <div className="flex flex-col items-start gap-3">
        <Pill variant="danger" icon={<LogOut size={17} strokeWidth={2.5} aria-hidden="true" />} onClick={() => void signOut()} className="w-full md:w-auto" data-testid="logout">
          Sign out
        </Pill>
        <p className="t-meta text-ink2" data-testid="version">
          Skyclerk {version}
        </p>
      </div>
    </Screen>
  )
}

/**
 * The signed-in person under the headline. With one account it also says that they own it, since no list of accounts does.
 */
function MorePerson({ name, email, marksOwner }: { name: string; email: string; marksOwner: boolean }) {
  return (
    <div className="pt-2.5" data-testid="person">
      <p className="flex flex-wrap items-baseline gap-x-2.5">
        <span className="t-name min-w-0 break-words text-ink">{name || 'Loading…'}</span>
        {marksOwner && <span className="t-label text-ink2">Owner</span>}
      </p>
      <p className="t-body mt-1 truncate text-ink2">{email}</p>
    </div>
  )
}

interface AccountRowProps {
  account: Account
  isOpen: boolean
  /** True when the signed-in person owns the account. What they are in the others is not known here. */
  isOwned: boolean
  onOpen: () => void
  /** Turns the star of the account on or off. */
  onStar: () => void
}

/** The classes that make one part of an account's row answer to the pointer and the keyboard. */
const PART_PRESS = 'transition-colors hover:bg-rule/60 active:bg-rule'

/**
 * One of the person's accounts. The open one is highlighted and ticked; a click on another one opens it.
 * The star at the end is a button of its own, so starring never switches the account.
 */
function AccountRow({ account, isOpen, isOwned, onOpen, onStar }: AccountRowProps) {
  const starred = Boolean(account.starred)
  const spoken = isOwned ? `${account.name}, Owner` : account.name
  return (
    <div className="-mx-2 flex w-[calc(100%+1rem)] items-stretch">
      <button type="button" className={cx('min-w-0 flex-1 px-2 text-left', PART_PRESS)} onClick={onOpen} aria-current={isOpen ? 'true' : undefined} aria-label={isOpen ? `${spoken}, open now` : `Switch to ${spoken}`} data-testid={`account-${account.id}`}>
        <span className="flex min-h-[54px] items-center gap-3 py-[5px]">
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3.5 gap-y-1">
            <span className={cx('t-name min-w-0 break-words', isOpen ? 'text-on-sun' : 'text-ink')}>
              <Marked on={isOpen} outset={6}>
                {account.name}
              </Marked>
            </span>
            {isOwned && <span className="t-label text-ink2">Owner</span>}
          </span>
          {isOpen ? (
            <>
              <HandNote small className="shrink-0 whitespace-nowrap">
                you’re here
              </HandNote>
              <PenSign kind="tick" color="var(--money-in)" />
            </>
          ) : (
            <span className={pillClass({ size: 'small' })}>Switch</span>
          )}
        </span>
      </button>
      <button type="button" className={cx('flex w-12 shrink-0 items-center justify-center', PART_PRESS)} onClick={onStar} aria-pressed={starred} aria-label={starred ? `Remove the star from ${account.name}` : `Star ${account.name}`} data-testid={`star-${account.id}`}>
        <Star size={21} strokeWidth={2.2} aria-hidden="true" className={starred ? 'fill-sun text-ink' : 'text-ink2'} />
      </button>
    </div>
  )
}
