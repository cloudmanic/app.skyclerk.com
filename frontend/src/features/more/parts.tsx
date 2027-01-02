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
import { RuledStack, SectionLabel } from '../../design/groups'
import { Avatar } from '../../design/marks'
import { AddDot } from '../../design/pen'
import { ListRow, ROW_PRESS } from '../../design/rows'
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

interface FormSectionProps {
  /** Leave it out where the headline of the screen already says what the fields are. */
  title?: string
  hint?: ReactNode
  children: ReactNode
}

/**
 * Lines of a paper form under a serif heading, with an optional hint below them. The heading is as high as
 * the heading of a `RowGroup`, so the two line up side by side.
 */
export function FormSection({ title, hint, children }: FormSectionProps) {
  return (
    <section className="w-full">
      {title && <SectionLabel className="pb-[9px]">{title}</SectionLabel>}
      <RuledStack className={title ? 'border-t-[1.5px] border-rule2' : undefined}>{children}</RuledStack>
      {hint && <LooseText className="mt-3">{hint}</LooseText>}
    </section>
  )
}

interface AddRowProps {
  title: string
  onClick: () => void
  testId?: string
}

/**
 * The last row of a group: the yellow dot that means Add everywhere, and what it adds.
 */
export function AddRow({ title, onClick, testId }: AddRowProps) {
  return (
    <button type="button" className={ROW_PRESS} onClick={onClick} data-testid={testId}>
      <ListRow title={title} leading={<AddDot size={30} />} />
    </button>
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
  /** A quiet line under the name. An empty one is left out. */
  detail?: string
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
  /** The screen. It is not drawn and asks the server for nothing until the role is known. */
  children: ReactNode
}

/**
 * Opens a screen about the people of the business to the owner and the admins only. It waits for the role, so that
 * a member never sees the screen go away.
 */
export function ManagersOnly({ title, back, width, children }: ManagersOnlyProps) {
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
        <LoadingState text="Getting everyone…" />
      ) : (
        <ErrorState message="We could not load the people. Please try again." onRetry={() => void refresh('members')} />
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

interface LaterChipProps {
  children: ReactNode
}

/**
 * A dashed pill for something the app does not have yet. It is no button, so nobody waits for a click to do something.
 */
export function LaterChip({ children }: LaterChipProps) {
  return <span className="t-small-strong inline-flex items-center rounded-full border-[1.5px] border-dashed border-(--dashed) px-[15px] py-[7px] whitespace-nowrap text-ink2">{children}</span>
}
