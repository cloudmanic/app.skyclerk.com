//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { EntryPlace, hasPlace, mapUrl } from './EntryPlace'

describe('hasPlace', () => {
  it('takes zero for both as no place', () => {
    expect(hasPlace({ lat: 0, lon: 0 })).toBe(false)
  })

  it('takes a point on the equator or on the zero meridian as a place', () => {
    expect(hasPlace({ lat: 0, lon: 36.8 })).toBe(true)
    expect(hasPlace({ lat: 51.48, lon: 0 })).toBe(true)
    expect(hasPlace({ lat: -33.86, lon: 151.2 })).toBe(true)
  })

  it('refuses what is not on the globe', () => {
    expect(hasPlace({ lat: 91, lon: 10 })).toBe(false)
    expect(hasPlace({ lat: 10, lon: -181 })).toBe(false)
    expect(hasPlace({ lat: Number.NaN, lon: 10 })).toBe(false)
  })
})

describe('mapUrl', () => {
  it('builds the map inside the page and the map on its own', () => {
    expect(mapUrl(44.0582, -121.3153, true)).toBe('https://www.google.com/maps?q=44.0582,-121.3153&z=15&output=embed')
    expect(mapUrl(44.0582, -121.3153, false)).toBe('https://www.google.com/maps?q=44.0582,-121.3153')
  })
})

describe('EntryPlace', () => {
  it('draws nothing for an entry without a place', () => {
    const { container } = render(<EntryPlace lat={0} lon={0} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('draws a map that loads only when it comes into view', () => {
    render(<EntryPlace lat={44.0582} lon={-121.3153} />)
    const map = screen.getByTitle('Map of where this entry was added')
    expect(map).toHaveAttribute('src', 'https://www.google.com/maps?q=44.0582,-121.3153&z=15&output=embed')
    expect(map).toHaveAttribute('loading', 'lazy')
    expect(screen.getByRole('heading', { name: 'Added here' })).toBeInTheDocument()
  })

  it('links to the same place in a full map, in a new tab', () => {
    render(<EntryPlace lat={44.0582} lon={-121.3153} />)
    const link = screen.getByRole('link', { name: 'Open in Maps' })
    expect(link).toHaveAttribute('href', 'https://www.google.com/maps?q=44.0582,-121.3153')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })
})
