//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { Link, useLocation } from 'react-router'
import { AddDot, PenUnderline } from '../design/pen'
import { cx } from '../lib/cx'
import { PLACES, PlaceGlyph, placeOf, type Place } from './places'
import { useShell } from './shell-context'

/**
 * The bar at the foot of a phone or tablet: the four places, with the raised yellow Add dot in the middle.
 */
export function BottomBar({ className }: { className?: string }) {
  const { pathname } = useLocation()
  const shell = useShell()
  const current = placeOf(pathname)

  /** Draws one place: its picture, its name, and a pen line under the current one. */
  function tab(place: Place) {
    const on = place.id === current
    return (
      <Link
        key={place.id}
        to={place.to}
        aria-current={on ? 'page' : undefined}
        aria-label={place.title}
        data-testid={`tab-${place.id}`}
        className={cx('flex min-h-11 min-w-0 flex-1 flex-col items-center gap-1 active:opacity-60', on ? 'text-nav-ink' : 'text-nav-dim')}
      >
        <PlaceGlyph place={place.id} />
        <span className="t-tab max-w-full truncate">{place.shortTitle}</span>
        <PenUnderline width={36} color="var(--sun)" className={cx('-mt-[3px] transition-opacity', on ? 'opacity-100' : 'opacity-0')} />
      </Link>
    )
  }

  return (
    <nav aria-label="Main" data-testid="bottom-bar" className={cx('surface-hero no-print border-t border-nav-edge !bg-nav pb-safe', className)}>
      <div className="mx-auto flex h-14 max-w-[520px] items-start px-1.5 pt-1.5">
        {tab(PLACES[0])}
        {tab(PLACES[1])}
        <button type="button" onClick={shell.openAddChooser} aria-label="Add" data-testid="tab-add" className="flex w-[78px] shrink-0 -translate-y-6 justify-center transition-transform active:scale-90">
          <AddDot size={60} ring="var(--nav)" />
        </button>
        {tab(PLACES[2])}
        {tab(PLACES[3])}
      </div>
    </nav>
  )
}
