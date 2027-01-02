//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { ReactNode } from 'react'
import { Camera, ChevronsUpDown, Minus, Plus } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import { switchAccount, useAccount } from '../api/core'
import { useRole } from '../api/members'
import { useOverlay } from '../design/overlays'
import { Blob, Swipe } from '../design/pen'
import { cx } from '../lib/cx'
import { PlaceGlyph, placeOf, placesFor } from './places'
import { useShell } from './shell-context'
import { mayLeaveForm } from './useLeaveGuard'

/**
 * Returns the function that asks which business to open, and opens it. A form with changes is asked about first, because it
 * belongs to the business that is open now.
 */
export function usePickAccount(): () => Promise<void> {
  const overlay = useOverlay()
  const { account, accounts } = useAccount()
  return async () => {
    const picked = await overlay.pickOne({
      title: 'Switch account',
      options: accounts.map((item) => ({ value: item.id, label: item.name, detail: item.starred ? 'Starred' : undefined })),
      selected: account?.id,
    })
    if (picked !== undefined && picked !== account?.id && (await mayLeaveForm())) switchAccount(picked)
  }
}

/**
 * The dark column down the left of a wide screen: the business, the places, and the ways to add.
 */
export function Sidebar({ className }: { className?: string }) {
  const { pathname } = useLocation()
  const { me, account, accounts } = useAccount()
  const { canManage } = useRole()
  const shell = useShell()
  const pickAccount = usePickAccount()
  const current = placeOf(pathname)
  const name = account?.name ?? 'Skyclerk'

  return (
    <nav aria-label="Main" data-testid="sidebar" className={cx('surface-hero flex w-[232px] flex-col border-r border-nav-edge !bg-nav px-5 pt-[26px] pb-[22px]', className)}>
      {accounts.length > 1 ? (
        <button
          type="button"
          onClick={() => void pickAccount()}
          aria-label={`Account: ${name}. Switch account`}
          data-testid="account-switcher"
          className="flex flex-col gap-[7px] rounded-[14px] border-[1.5px] border-white/30 px-3 py-[11px] text-left hover:border-white/55 active:opacity-60"
        >
          <span className="flex w-full items-center gap-2">
            <span className="t-business line-clamp-2 min-w-0 flex-1 text-nav-ink">{name}</span>
            <ChevronsUpDown size={14} strokeWidth={2.8} className="shrink-0 text-nav-ink" aria-hidden="true" />
          </span>
          <span className="t-meta text-[12.5px] text-nav-dim">Switch account</span>
        </button>
      ) : (
        <p className="t-business line-clamp-2 px-2 py-1.5 text-[21px] text-nav-ink" data-testid="account-name">
          {name}
        </p>
      )}

      <ul className="mt-7">
        {placesFor(canManage).map((place) => {
          const on = place.id === current
          return (
            <li key={place.id}>
              <Link
                to={place.to}
                aria-current={on ? 'page' : undefined}
                data-testid={`tab-${place.id}`}
                className={cx('relative z-0 flex h-[50px] items-center gap-[13px] px-2.5 transition-colors active:opacity-60', on ? 'text-on-sun' : 'text-nav-dim hover:text-nav-ink')}
              >
                {on && <Swipe className="absolute top-1/2 -left-0.5 -z-10 h-[34px] w-[164px] -translate-y-1/2 animate-swipe text-[34px]" style={{ rotate: '-1.2deg' }} />}
                <PlaceGlyph place={place.id} />
                <span className="t-body-strong text-[16px]">{place.title}</span>
              </Link>
            </li>
          )
        })}
      </ul>

      <span className="min-h-4 flex-1" />

      <div className="flex flex-col gap-0.5">
        <Adder title="Add income" icon={<Plus size={17} strokeWidth={3.2} />} testId="add-income" onClick={() => shell.addEntry('income')} />
        <Adder title="Add expense" icon={<Minus size={17} strokeWidth={3.2} />} testId="add-expense" onClick={() => shell.addEntry('expense')} />
        <Adder title="Snap a receipt" icon={<Camera size={16} strokeWidth={2.6} />} testId="snap-receipt" onClick={() => shell.snapReceipt()} />
      </div>

      {me && (
        <p className="t-meta mt-[18px] truncate pl-2 text-nav-dim">
          {me.first_name} {me.last_name}
        </p>
      )}
    </nav>
  )
}

/**
 * One of the ways to add at the foot of the sidebar: a yellow blob with a sign, and the words.
 */
function Adder({ title, icon, testId, onClick }: { title: string; icon: ReactNode; testId: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} data-testid={testId} className="group flex h-12 items-center gap-3 text-left active:opacity-60">
      <Blob size={36} className="transition-transform group-hover:scale-110">
        <span className="text-on-sun">{icon}</span>
      </Blob>
      <span className="t-button-main truncate text-[17px] text-nav-ink">{title}</span>
    </button>
  )
}
