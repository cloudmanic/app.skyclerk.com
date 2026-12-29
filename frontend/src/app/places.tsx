//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { Camera } from 'lucide-react'

/** The four main places of the app. Every screen belongs to one of them. */
export type PlaceId = 'dashboard' | 'ledger' | 'snapclerk' | 'more'

/** A place, with what the sidebar and the bottom bar call it. */
export interface Place {
  id: PlaceId
  to: string
  title: string
  /** The short name that fits under an icon in the bottom bar. */
  shortTitle: string
}

export const PLACES: Place[] = [
  { id: 'dashboard', to: '/', title: 'Dashboard', shortTitle: 'Dashboard' },
  { id: 'ledger', to: '/ledger', title: 'Ledger', shortTitle: 'Ledger' },
  { id: 'snapclerk', to: '/snapclerk', title: 'Snap!Clerk', shortTitle: 'Snap!Clerk' },
  { id: 'more', to: '/more', title: 'More', shortTitle: 'More' },
]

/**
 * Returns the place a path belongs to, which is the one the sidebar and the bottom bar mark as current.
 */
export function placeOf(pathname: string): PlaceId {
  if (pathname.startsWith('/ledger')) return 'ledger'
  if (pathname.startsWith('/snapclerk')) return 'snapclerk'
  if (pathname.startsWith('/more') || pathname.startsWith('/settings') || pathname.startsWith('/support')) return 'more'
  return 'dashboard'
}

/**
 * Says whether a path is the first screen of a place. Only those screens show the bottom bar on a phone,
 * so a screen further in has the whole height and its own Back.
 */
export function isPlaceRoot(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  return PLACES.some((place) => place.to === path)
}

/**
 * The small picture of a place, drawn in the colour of the text around it.
 */
export function PlaceGlyph({ place, size = 24 }: { place: PlaceId; size?: number }) {
  if (place === 'snapclerk') return <Camera size={size - 2} strokeWidth={2.4} fill="currentColor" stroke="var(--nav)" aria-hidden="true" />
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {place === 'dashboard' && (
        <>
          <rect x="3" y="11" width="4" height="10" />
          <rect x="10" y="3" width="4" height="18" />
          <rect x="17" y="14" width="4" height="7" />
        </>
      )}
      {place === 'ledger' && <path fillRule="evenodd" d="M5 2h14a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm2 5v2h10V7H7Zm0 4v2h10v-2H7Zm0 4v2h6v-2H7Z" />}
      {place === 'more' && (
        <>
          <circle cx="5" cy="12" r="2.3" />
          <circle cx="12" cy="12" r="2.3" />
          <circle cx="19" cy="12" r="2.3" />
        </>
      )}
    </svg>
  )
}
