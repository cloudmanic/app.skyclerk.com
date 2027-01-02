//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { Camera } from 'lucide-react'

/** The main places of the app. Every screen belongs to one of them. */
export type PlaceId = 'dashboard' | 'ledger' | 'time' | 'invoices' | 'snapclerk' | 'more'

/** A place, with what the sidebar and the bottom bar call it. */
export interface Place {
  id: PlaceId
  to: string
  title: string
  /** The short name that fits under an icon in the bottom bar. */
  shortTitle: string
}

const DASHBOARD: Place = { id: 'dashboard', to: '/', title: 'Dashboard', shortTitle: 'Dashboard' }
const LEDGER: Place = { id: 'ledger', to: '/ledger', title: 'Ledger', shortTitle: 'Ledger' }
const TIME: Place = { id: 'time', to: '/time', title: 'Time', shortTitle: 'Time' }
const INVOICES: Place = { id: 'invoices', to: '/invoices', title: 'Invoices', shortTitle: 'Invoices' }
const SNAPCLERK: Place = { id: 'snapclerk', to: '/snapclerk', title: 'Snap!Clerk', shortTitle: 'Snap!Clerk' }
const MORE: Place = { id: 'more', to: '/more', title: 'More', shortTitle: 'More' }

/** Every place, in the order of the sidebar. */
export const PLACES: Place[] = [DASHBOARD, LEDGER, TIME, INVOICES, SNAPCLERK, MORE]

/** The places with room in the bar of a phone. The Add button stands between the second and the third. */
export const BAR_PLACES: [Place, Place, Place, Place] = [DASHBOARD, LEDGER, SNAPCLERK, MORE]

/**
 * Returns the places a person may see. A member sees no amounts, so Invoices is left out for them.
 */
export function placesFor(canManage: boolean): Place[] {
  return canManage ? PLACES : PLACES.filter((place) => place !== INVOICES)
}

/** The place behind the first part of an address. Every part that is not here belongs to the Dashboard. */
const PLACE_BY_PART = new Map<string, PlaceId>([
  ['ledger', 'ledger'],
  ['time', 'time'],
  ['projects', 'time'],
  ['invoices', 'invoices'],
  ['snapclerk', 'snapclerk'],
  ['more', 'more'],
  ['settings', 'more'],
  ['clients', 'more'],
  ['support', 'more'],
])

/**
 * Returns the place a path belongs to, which is the one the sidebar marks as current. The router opens `/Time` as
 * `/time`, so capital letters do not count here either.
 */
export function placeOf(pathname: string): PlaceId {
  return PLACE_BY_PART.get((pathname.split('/')[1] ?? '').toLowerCase()) ?? 'dashboard'
}

/**
 * Returns the place the bar of a phone marks for a path. Time and Invoices have no room in the bar and are opened
 * from More, so More is marked for them.
 */
export function barPlaceOf(pathname: string): PlaceId {
  const place = placeOf(pathname)
  return BAR_PLACES.some((item) => item.id === place) ? place : 'more'
}

/**
 * Says whether a path is the first screen of a place. Only those screens show the bottom bar on a phone,
 * so a screen further in has the whole height and its own Back. Projects counts as one, because it stands
 * beside the timesheet and not behind it.
 */
export function isPlaceRoot(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '').toLowerCase() : pathname
  return path === '/projects' || PLACES.some((place) => place.to === path)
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
      {place === 'time' && <path fillRule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 5v4.5l3.3 2-1 1.7L11 12.6V7h2Z" />}
      {place === 'invoices' && <path fillRule="evenodd" d="M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm7 1.8V9h5.2L13 3.8ZM8 13v2h8v-2H8Zm0 4v2h5v-2H8Z" />}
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
