//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { afterEach, describe, expect, it, vi } from 'vitest'
import { browserTimeZone, describeTimeZone, timeZoneOptions } from './timezones'

/** A moment in winter: 4:12 PM in Los Angeles. */
const NOW = new Date('2027-01-16T00:12:00Z')

afterEach(() => {
  vi.restoreAllMocks()
})

describe('describeTimeZone', () => {
  it.each([
    ['America/Los_Angeles', 'Los Angeles', 'Pacific Time, 4:12 PM now'],
    ['America/Denver', 'Denver', 'Mountain Time, 5:12 PM now'],
    ['America/Kentucky/Louisville', 'Louisville', 'Eastern Time, 7:12 PM now'],
  ])('puts %s in words', (zone, city, detail) => {
    expect(describeTimeZone(zone, NOW)).toMatchObject({ city, detail })
  })

  it('uses the name a city has today', () => {
    expect(describeTimeZone('Asia/Calcutta', NOW).city).toBe('Kolkata')
  })

  it('names a zone that this browser does not know by its city alone', () => {
    expect(describeTimeZone('America/New_Place', NOW)).toEqual({ city: 'New Place', name: '', time: '', detail: '' })
  })
})

describe('timeZoneOptions', () => {
  it('puts the zone of this browser first and the others in the order of their cities', () => {
    vi.spyOn(Intl, 'supportedValuesOf').mockReturnValue(['Africa/Abidjan', 'America/Denver', 'America/Los_Angeles', 'America/Boise'])
    const options = timeZoneOptions('America/Denver', NOW, 'America/Los_Angeles')
    expect(options.map((option) => option.label)).toEqual(['Los Angeles', 'Abidjan', 'Boise', 'Denver'])
    expect(options[0]).toMatchObject({ value: 'America/Los_Angeles', detail: 'Pacific Time, 4:12 PM now' })
    expect(options[0].keywords).toContain('America/Los_Angeles')
    expect(options[0].keywords).toContain('Pacific Time')
  })

  it('adds the chosen zone when the list of this browser does not have it', () => {
    vi.spyOn(Intl, 'supportedValuesOf').mockReturnValue(['America/Denver'])
    expect(timeZoneOptions('America/New_Place', NOW, 'America/Denver')).toEqual([
      expect.objectContaining({ value: 'America/Denver' }),
      { value: 'America/New_Place', label: 'New Place', detail: undefined, keywords: expect.stringContaining('America/New Place') },
    ])
  })

  it('has a renamed zone once, as it is stored, and finds it by both names', () => {
    vi.spyOn(Intl, 'supportedValuesOf').mockReturnValue(['America/Denver', 'Asia/Calcutta'])
    const options = timeZoneOptions('Asia/Kolkata', NOW, 'Asia/Calcutta')
    expect(options.map((option) => [option.value, option.label])).toEqual([
      ['Asia/Kolkata', 'Kolkata'],
      ['America/Denver', 'Denver'],
    ])
    const [listed] = timeZoneOptions('America/Denver', NOW, 'Asia/Calcutta')
    expect(listed).toMatchObject({ value: 'Asia/Calcutta', label: 'Kolkata' })
    expect(listed.keywords).toContain('Asia/Calcutta')
    expect(listed.keywords).toContain('Asia/Kolkata')
  })

  it('has every zone once, and none without a name', () => {
    const options = timeZoneOptions('America/Denver', NOW, 'America/Denver')
    expect(new Set(options.map((option) => option.value)).size).toBe(options.length)
    expect(options.length).toBeGreaterThan(300)
    expect(options.every((option) => option.label && option.detail)).toBe(true)
  })
})

describe('browserTimeZone', () => {
  it('is the zone of this browser, or nothing when that cannot be read', () => {
    expect(browserTimeZone()).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone)
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({} as Intl.ResolvedDateTimeFormatOptions)
    expect(browserTimeZone()).toBe('')
  })
})
