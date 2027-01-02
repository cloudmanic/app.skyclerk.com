//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import type { PickOption } from '../design/overlays'

/** Zones that got a new name. Many browsers list the old one, and the two are the same zone. */
const NEW_NAMES: Record<string, string> = {
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'America/Catamarca': 'America/Argentina/Catamarca',
  'America/Coral_Harbour': 'America/Atikokan',
  'America/Cordoba': 'America/Argentina/Cordoba',
  'America/Godthab': 'America/Nuuk',
  'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Jujuy': 'America/Argentina/Jujuy',
  'America/Louisville': 'America/Kentucky/Louisville',
  'America/Mendoza': 'America/Argentina/Mendoza',
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'Europe/Kiev': 'Europe/Kyiv',
  'Pacific/Enderbury': 'Pacific/Kanton',
  'Pacific/Ponape': 'Pacific/Pohnpei',
  'Pacific/Truk': 'Pacific/Chuuk',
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
 * Returns the name a zone has today.
 */
function newName(zone: string): string {
  return NEW_NAMES[zone] ?? zone
}

/**
 * Puts a time zone in words for a person who knows cities, not zone names.
 */
export function describeTimeZone(zone: string, now: Date = new Date()): TimeZoneWords {
  const city = (newName(zone).split('/').pop() ?? '').replaceAll('_', ' ')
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
 * added when this browser's list does not have it, so that it can always be seen and kept. A zone with an old
 * and a new name is there once, and the search finds it by both.
 */
export function timeZoneOptions(chosen: string, now: Date = new Date(), own: string = browserTimeZone()): Array<PickOption<string>> {
  const zones = new Map<string, string>()
  for (const zone of [...Intl.supportedValuesOf('timeZone'), own, chosen]) if (zone) zones.set(newName(zone), zone)
  const options = [...zones].map(([name, zone]) => {
    const words = describeTimeZone(zone, now)
    return { value: zone, label: words.city, detail: words.detail || undefined, keywords: [words.name, zone, name, name.replaceAll('_', ' ')].join(' ') }
  })
  /** Says whether a choice is the zone of this browser. */
  const isOwn = (option: PickOption<string>) => Boolean(own) && newName(option.value) === newName(own)
  return options.sort((a, b) => Number(isOwn(b)) - Number(isOwn(a)) || a.label.localeCompare(b.label) || a.value.localeCompare(b.value))
}
