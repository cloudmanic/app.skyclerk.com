//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { ReactNode } from 'react'
import { ArrowUpRight, Lock } from 'lucide-react'
import { useAccount } from '../../api/core'
import type { User } from '../../api/types'
import { useUsers } from '../../api/users'
import { Avatar } from '../../design/marks'
import { ROW_PRESS } from '../../design/rows'
import { EmptyState } from '../../design/states'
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
  /** What the owner looks after, as in "The owner of this account looks after the subscription." */
  message: string
}

/**
 * What a member who is not the owner sees in place of something only the owner may change. It names the
 * owner, so the member knows whom to ask.
 */
export function OwnerOnly({ message }: OwnerOnlyProps) {
  const { account } = useAccount()
  const owner = useOwner(account?.owner_id)
  return (
    <EmptyState icon={<Lock size={22} strokeWidth={2.4} aria-hidden="true" />} title="For the owner only" message={message}>
      {owner && (
        <p className="t-body-strong text-ink" data-testid="owner-name">
          The owner is {listName(owner)}.
        </p>
      )}
    </EmptyState>
  )
}

/**
 * The person who owns the open business, once the people have loaded. The business only holds the owner's id.
 */
export function useOwner(ownerId?: number): User | undefined {
  const { data: users } = useUsers({ enabled: ownerId !== undefined })
  return users?.find((user) => user.id === ownerId)
}
