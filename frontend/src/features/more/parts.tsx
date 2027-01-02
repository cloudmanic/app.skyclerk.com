//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { Fragment, type ReactNode } from 'react'
import { ArrowUpRight, Lock } from 'lucide-react'
import { useAccount, useRefresh } from '../../api/core'
import { useMembers, useRole, type GivenRole, type Member, type Role } from '../../api/members'
import type { User } from '../../api/types'
import { RadioGroup, type RadioOption } from '../../design/choices'
import { Columns, FormSection } from '../../design/groups'
import { Avatar } from '../../design/marks'
import { InfoRow, ROW_PRESS } from '../../design/rows'
import { Screen } from '../../design/screen'
import { EmptyState, ErrorState, LoadingState } from '../../design/states'
import { cx } from '../../lib/cx'
import { fullName } from '../../lib/text'

/**
 * Returns the name a person goes by in a list: "First Last", or the email of someone without a name.
 */
export function listName(user: Pick<User, 'first_name' | 'last_name' | 'email'> | null | undefined): string {
  if (!user) return ''
  return fullName(user.first_name, user.last_name) || user.email
}

interface LooseTextProps {
  children: ReactNode
  className?: string
}

/**
 * A line of quiet running text beside a form or a list.
 */
export function LooseText({ children, className }: LooseTextProps) {
  return <p className={cx('t-small max-w-prose text-ink2', className)}>{children}</p>
}

/**
 * Sets the sections of a form in two columns, and in one on anything too narrow for two forms side by side.
 */
export function FormColumns({ left, right }: { left: ReactNode; right: ReactNode }) {
  return (
    <Columns className="max-lg:!grid-cols-1">
      <div className="flex min-w-0 flex-col gap-[26px]">{left}</div>
      <div className="flex min-w-0 flex-col gap-[26px]">{right}</div>
    </Columns>
  )
}

/**
 * One fact in a form section, for somebody who may read a form but not change it. A long address or website breaks
 * where it must.
 */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <dl>
      <InfoRow label={label}>{children && <span className="block [overflow-wrap:anywhere]">{children}</span>}</InfoRow>
    </dl>
  )
}

interface LinkRowProps {
  title: string
  subtitle?: string
  icon?: ReactNode
  /** An address outside the app, or a `mailto:` link. */
  href: string
  testId?: string
}

/**
 * A row that leaves the app: a web page opens in a new tab, and the arrow at the end says so.
 */
export function LinkRow({ title, subtitle, icon, href, testId }: LinkRowProps) {
  const isWeb = /^https?:/.test(href)
  return (
    <a href={href} className={ROW_PRESS} data-testid={testId} {...(isWeb ? { target: '_blank', rel: 'noreferrer' } : {})}>
      <span className={cx('flex items-center gap-3 py-2', subtitle ? 'min-h-[58px]' : 'min-h-12')}>
        {icon && <span className="flex size-[26px] shrink-0 items-center justify-center text-ink">{icon}</span>}
        <span className="min-w-0 flex-1">
          <span className="t-body-strong block truncate text-ink">{title}</span>
          {subtitle && <span className="t-meta mt-1 block truncate text-ink2">{subtitle}</span>}
        </span>
        <ArrowUpRight size={16} strokeWidth={2.5} className="shrink-0 text-ink2" aria-hidden="true" />
        {isWeb && <span className="sr-only">(opens in a new tab)</span>}
      </span>
    </a>
  )
}

interface RowActionProps {
  /** What the button does and to which row, as in "Delete Travel". */
  label: string
  icon: ReactNode
  danger?: boolean
  onClick: () => void
}

/**
 * A quiet icon at the end of a row that does something to the row.
 */
export function RowAction({ label, icon, danger, onClick }: RowActionProps) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={cx('flex size-11 shrink-0 items-center justify-end hover:opacity-70 active:opacity-55', danger ? 'text-out' : 'text-ink2')}>
      {icon}
    </button>
  )
}

interface HeroPersonProps {
  name: string
  /** A quiet line under the name, which may hold links. An empty one is left out. */
  detail?: ReactNode
  /** The picture the server made, when there is one. */
  url?: string | null
  /** Larger where the name stands in for the headline of the screen. */
  big?: boolean
}

/**
 * A person in a hero: their picture as a sticker, their name and a quiet line under it.
 */
export function HeroPerson({ name, detail, url, big }: HeroPersonProps) {
  return (
    <div className="flex items-center gap-[18px] pt-4 pl-1">
      <Avatar name={name} url={url} size="large" />
      <div className="min-w-0 flex-1">
        <p className={cx(big ? 't-title-sm' : 't-headline', 'line-clamp-3 break-words text-ink')}>{name}</p>
        {detail && <p className="t-body mt-[5px] line-clamp-2 break-words text-ink2">{detail}</p>}
      </div>
    </div>
  )
}

interface OwnerOnlyProps {
  title?: string
  /**
   * What the owner looks after, as in "The owner of this account looks after the subscription." A function gets the
   * name of the owner to use in the sentence, or "the owner" while it is not known.
   */
  message: string | ((owner: string) => string)
}

/**
 * What a person sees in place of something they may not open. It names the owner, so they know whom to ask.
 */
export function OwnerOnly({ title = 'For the owner only', message }: OwnerOnlyProps) {
  const { account } = useAccount()
  const owner = useOwner(account?.owner_id)
  const isSentence = typeof message === 'function'
  return (
    <EmptyState icon={<Lock size={22} strokeWidth={2.4} aria-hidden="true" />} title={title} message={isSentence ? message(listName(owner) || 'the owner') : message}>
      {owner && !isSentence && (
        <p className="t-body-strong text-ink" data-testid="owner-name">
          The owner is {listName(owner)}.
        </p>
      )}
    </EmptyState>
  )
}

/**
 * The person who owns the open business, once the people have loaded. The business only holds the owner's id. It
 * reads the members, because the list of users is closed to a member.
 */
export function useOwner(ownerId?: number): Member | undefined {
  const { data: members } = useMembers('active', { enabled: ownerId !== undefined })
  return members?.find((member) => member.user_id === ownerId)
}

interface ManagersOnlyProps {
  title: string
  back: string
  width?: 'form' | 'regular' | 'wide'
  /** What to say while the role loads, and when it does not. Use the words of the screen, so that they do not change under the reader. */
  loadingText?: string
  errorText?: string
  /** The screen. It is not drawn and asks the server for nothing until the role is known. */
  children: ReactNode
}

/**
 * Opens a screen to the owner and the admins only. It waits for the role, so that
 * a member never sees the screen go away.
 */
export function ManagersOnly({ title, back, width, loadingText = 'Getting everyone…', errorText = 'We could not load the people. Please try again.', children }: ManagersOnlyProps) {
  const { account } = useAccount()
  const { role, canManage, isLoading } = useRole()
  const refresh = useRefresh()
  // Another business starts the screen again, so nothing typed for one can be saved in the other.
  if (canManage) return <Fragment key={account?.id}>{children}</Fragment>
  return (
    <Screen title={title} back={back} width={width}>
      {role ? (
        <OwnerOnly title="For the owner and admins" message={(owner) => `Ask ${owner} if something here should change.`} />
      ) : isLoading ? (
        <LoadingState text={loadingText} />
      ) : (
        <ErrorState message={errorText} onRetry={() => void refresh('members')} />
      )}
    </Screen>
  )
}

/** The word for each role. */
export const ROLE_NAMES: Record<Role, string> = { owner: 'Owner', admin: 'Admin', member: 'Member' }

const ROLE_OPTIONS: Array<RadioOption<GivenRole>> = [
  { value: 'admin', label: ROLE_NAMES.admin, detail: 'Sees and changes everything. Billing and closing the business stay with the owner.' },
  { value: 'member', label: ROLE_NAMES.member, detail: 'Tracks their own time. Sees no rates, no amounts and no invoices.' },
]

interface RoleSectionProps {
  title: string
  value: GivenRole
  onChange: (role: GivenRole) => void
  problem?: string | null
}

/**
 * The choice of what a person may do, in the same words for an invite and for somebody who is in the business.
 */
export function RoleSection({ title, value, onChange, problem }: RoleSectionProps) {
  return (
    <FormSection title={title} hint="Some screens are not ready for members yet.">
      <RadioGroup label={title} value={value} options={ROLE_OPTIONS} onChange={onChange} problem={problem} />
    </FormSection>
  )
}
