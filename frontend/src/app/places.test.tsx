//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { isPlaceRoot, placeOf, PlaceGlyph, PLACES, type PlaceId } from './places'

describe('PLACES', () => {
  it('lists the four places in the order the bars show them', () => {
    expect(PLACES.map((place) => place.id)).toEqual(['dashboard', 'ledger', 'snapclerk', 'more'])
    expect(PLACES.map((place) => place.to)).toEqual(['/', '/ledger', '/snapclerk', '/more'])
  })

  it('gives every place a title and a short title', () => {
    for (const place of PLACES) {
      expect(place.title).not.toBe('')
      expect(place.shortTitle).not.toBe('')
    }
    expect(PLACES.map((place) => place.title)).toEqual(['Dashboard', 'Ledger', 'Snap!Clerk', 'More'])
  })
})

describe('placeOf', () => {
  it.each<[string, PlaceId]>([
    ['/', 'dashboard'],
    ['/reports', 'dashboard'],
    ['/reports/income-statement', 'dashboard'],
    ['/activity', 'dashboard'],
    ['/ledger', 'ledger'],
    ['/ledger/12', 'ledger'],
    ['/ledger/12/edit', 'ledger'],
    ['/snapclerk', 'snapclerk'],
    ['/snapclerk/7', 'snapclerk'],
    ['/more', 'more'],
    ['/settings/profile', 'more'],
    ['/settings/contacts/5', 'more'],
    ['/support', 'more'],
    ['/somewhere-else', 'dashboard'],
  ])('puts %s in %s', (path, place) => {
    expect(placeOf(path)).toBe(place)
  })
})

describe('isPlaceRoot', () => {
  it.each(['/', '/ledger', '/snapclerk', '/more'])('says %s is the first screen of a place', (path) => {
    expect(isPlaceRoot(path)).toBe(true)
  })

  it('allows a slash at the end', () => {
    expect(isPlaceRoot('/ledger/')).toBe(true)
    expect(isPlaceRoot('/more//')).toBe(true)
  })

  it.each(['/ledger/12', '/ledger/12/edit', '/snapclerk/7', '/reports', '/activity', '/settings/profile', '/support', '/ledgers', ''])('says %j is not', (path) => {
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
    expect(new Set(drawn).size).toBe(4)
  })

  it('is drawn at the size asked for', () => {
    const { container } = render(<PlaceGlyph place="ledger" size={30} />)
    expect(container.querySelector('svg')).toHaveAttribute('width', '30')
    expect(container.querySelector('svg')).toHaveAttribute('height', '30')
  })
})
