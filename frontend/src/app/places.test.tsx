//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BAR_PLACES, barPlaceOf, isPlaceRoot, placeOf, PlaceGlyph, PLACES, placesFor, type PlaceId } from './places'

describe('PLACES', () => {
  it('lists the six places in the order the sidebar shows them', () => {
    expect(PLACES.map((place) => place.id)).toEqual(['dashboard', 'ledger', 'time', 'invoices', 'snapclerk', 'more'])
    expect(PLACES.map((place) => place.to)).toEqual(['/', '/ledger', '/time', '/invoices', '/snapclerk', '/more'])
  })

  it('gives every place a title and a short title', () => {
    for (const place of PLACES) {
      expect(place.title).not.toBe('')
      expect(place.shortTitle).not.toBe('')
    }
    expect(PLACES.map((place) => place.title)).toEqual(['Dashboard', 'Ledger', 'Time', 'Invoices', 'Snap!Clerk', 'More'])
  })
})

describe('BAR_PLACES', () => {
  it('lists the four places of the phone bar in their order', () => {
    expect(BAR_PLACES.map((place) => place.id)).toEqual(['dashboard', 'ledger', 'snapclerk', 'more'])
  })
})

describe('placesFor', () => {
  it('gives the owner and admins every place', () => {
    expect(placesFor(true)).toEqual(PLACES)
  })

  it('leaves Invoices out for a member, and only that', () => {
    expect(placesFor(false).map((place) => place.id)).toEqual(['dashboard', 'ledger', 'time', 'snapclerk', 'more'])
  })
})

/** Every kind of address, with the place the sidebar marks and the place the phone bar marks. */
const MARKS: [string, PlaceId, PlaceId][] = [
  ['/', 'dashboard', 'dashboard'],
  ['/reports', 'dashboard', 'dashboard'],
  ['/reports/income-statement', 'dashboard', 'dashboard'],
  ['/activity', 'dashboard', 'dashboard'],
  ['/ledger', 'ledger', 'ledger'],
  ['/ledger/', 'ledger', 'ledger'],
  ['/ledger/12', 'ledger', 'ledger'],
  ['/ledger/12/edit', 'ledger', 'ledger'],
  ['/time', 'time', 'more'],
  ['/time/week', 'time', 'more'],
  ['/projects', 'time', 'more'],
  ['/projects/12', 'time', 'more'],
  ['/projects/12/edit', 'time', 'more'],
  ['/invoices', 'invoices', 'more'],
  ['/invoices/5', 'invoices', 'more'],
  ['/snapclerk', 'snapclerk', 'snapclerk'],
  ['/snapclerk/7', 'snapclerk', 'snapclerk'],
  ['/more', 'more', 'more'],
  ['/settings/profile', 'more', 'more'],
  ['/settings/contacts/5', 'more', 'more'],
  ['/clients', 'more', 'more'],
  ['/clients/12', 'more', 'more'],
  ['/support', 'more', 'more'],
  ['/somewhere-else', 'dashboard', 'dashboard'],
  // Only whole parts of an address count.
  ['/timeline', 'dashboard', 'dashboard'],
  ['/projections', 'dashboard', 'dashboard'],
  ['/invoices-old', 'dashboard', 'dashboard'],
  ['/ledgers', 'dashboard', 'dashboard'],
  ['/reports/time', 'dashboard', 'dashboard'],
  // The router does not care about capital letters.
  ['/Time', 'time', 'more'],
  ['/LEDGER/12', 'ledger', 'ledger'],
]

describe('placeOf', () => {
  it.each(MARKS)('puts %s in %s', (path, place) => {
    expect(placeOf(path)).toBe(place)
  })
})

describe('barPlaceOf', () => {
  it.each(MARKS)('marks the place in the phone bar for %s (the sidebar marks %s, the bar %s)', (path, _place, barPlace) => {
    expect(barPlaceOf(path)).toBe(barPlace)
  })
})

describe('isPlaceRoot', () => {
  it.each(['/', '/ledger', '/time', '/projects', '/invoices', '/snapclerk', '/more'])('says %s is the first screen of a place', (path) => {
    expect(isPlaceRoot(path)).toBe(true)
  })

  it('allows a slash at the end', () => {
    expect(isPlaceRoot('/ledger/')).toBe(true)
    expect(isPlaceRoot('/more//')).toBe(true)
    expect(isPlaceRoot('/projects/')).toBe(true)
  })

  it('does not care about capital letters, as the router does not', () => {
    expect(isPlaceRoot('/Invoices')).toBe(true)
    expect(isPlaceRoot('/Projects')).toBe(true)
  })

  it.each(['/ledger/12', '/ledger/12/edit', '/snapclerk/7', '/reports', '/activity', '/settings/profile', '/support', '/time/week', '/projects/12', '/invoices/5', '/clients', '/ledgers', '/timeline', ''])('says %j is not', (path) => {
    expect(isPlaceRoot(path)).toBe(false)
  })
})

describe('PlaceGlyph', () => {
  it('draws a picture of its own for each place, for the eye only', () => {
    const drawn = PLACES.map((place) => {
      const { container } = render(<PlaceGlyph place={place.id} />)
      const svg = container.querySelector('svg')
      expect(svg).toHaveAttribute('aria-hidden', 'true')
      expect(svg?.children.length).toBeGreaterThan(0)
      return svg?.innerHTML
    })
    expect(new Set(drawn).size).toBe(6)
  })

  it('is drawn at the size asked for', () => {
    const { container } = render(<PlaceGlyph place="ledger" size={30} />)
    expect(container.querySelector('svg')).toHaveAttribute('width', '30')
    expect(container.querySelector('svg')).toHaveAttribute('height', '30')
  })
})
