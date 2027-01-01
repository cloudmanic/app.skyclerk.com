//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import type { PickOption } from '../design/overlays'

/** Cities that the browser's list still knows by an older name. */
const CITY_NAMES: Record<string, string> = {
  'America/Godthab': 'Nuuk',
  'Asia/Calcutta': 'Kolkata',
  'Asia/Katmandu': 'Kathmandu',
  'Asia/Rangoon': 'Yangon',
  'Asia/Saigon': 'Ho Chi Minh City',
  'Europe/Kiev': 'Kyiv',
}

/** A time zone in words. */
export interface TimeZoneWords {
  /** The city that stands for the zone, such as "Los Angeles". */
  city: string
  /** The name of the zone, such as "Pacific Time". Blank for a zone that the browser does not know. */
  name: string
  /** The time there, such as "4:12 PM". */
  time: string
  /** The name and the time together, such as "Pacific Time, 4:12 PM now". */
  detail: string
}

/**
 * Returns the time zone of this browser, such as "America/Denver", or an empty text when it keeps that to itself.
 */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''
  } catch {
    return ''
  }
}

/**
 * Puts a time zone in words for a person who knows cities, not zone names.
 */
export function describeTimeZone(zone: string, now: Date = new Date()): TimeZoneWords {
  const city = CITY_NAMES[zone] ?? (zone.split('/').pop() ?? '').replaceAll('_', ' ')
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit', timeZoneName: 'longGeneric' }).formatToParts(now)
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? ''
    const name = part('timeZoneName')
    const time = `${part('hour')}:${part('minute')} ${part('dayPeriod')}`
    return { city, name, time, detail: `${name}, ${time} now` }
  } catch {
    // The server can know a zone that this browser does not.
    return { city, name: '', time: '', detail: '' }
  }
}

/**
 * The time zones to choose from: the one of this browser first, then the others by city. The chosen zone is
 * added when this browser's list does not have it, so that it can always be seen and kept.
 */
export function timeZoneOptions(chosen: string, now: Date = new Date(), own: string = browserTimeZone()): Array<PickOption<string>> {
  const zones = new Set(Intl.supportedValuesOf('timeZone'))
  for (const zone of [own, chosen]) if (zone) zones.add(zone)
  const options = [...zones].map((zone) => {
    const { city, name, detail } = describeTimeZone(zone, now)
    return { value: zone, label: city, detail: detail || undefined, keywords: `${name} ${zone} ${zone.replaceAll('_', ' ')}` }
  })
  return options.sort((a, b) => Number(b.value === own) - Number(a.value === own) || a.label.localeCompare(b.label) || a.value.localeCompare(b.value))
}
