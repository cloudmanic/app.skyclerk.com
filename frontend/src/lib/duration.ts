//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { MINUS } from './money'

/** How a business writes time: "1:30" or "1.50". */
export type DurationFormat = 'hhmm' | 'decimal'

/** The longest time the server takes: 1,000 hours. */
export const MAX_SECONDS = 3_600_000

// These are the patterns of the server's `duration.Parse`, and the tests of both read one file. The spaces are
// listed because `\s` stands for more of them here than it does there.
const EDGES = /^\p{White_Space}+|\p{White_Space}+$/gu
const CLOCK = /^([0-9]*):([0-9]{2})$/
const HOURS = /^([0-9]*)(?:[.,]([0-9]*))?[\t\n\f\r ]*h?$/
const MINUTES = /^([0-9]+)[\t\n\f\r ]*(?:min|m)$/
const BOTH = /^([0-9]+)[\t\n\f\r ]*h[\t\n\f\r ]*([0-9]{1,2})[\t\n\f\r ]*(?:min|m)?$/

/**
 * Adds hours and minutes that are written as digits, rounded half up to a whole second. Whole numbers are used
 * all the way, because most decimal hours have no exact value as a fraction and could then round the other way
 * than on the server.
 */
function total(hours: string, decimals: string, minutes: string): number {
  const scale = 10n ** BigInt(decimals.length)
  const parts = BigInt(hours + decimals) * 3600n + BigInt(minutes) * 60n * scale
  return Number((2n * parts + scale) / (2n * scale))
}

/**
 * Reads a typed time of any length, in seconds, or gives null for text that is no time. Use it to tell a time that
 * is too long from text that cannot be read, and `parseDuration` for everything else.
 */
export function readDuration(text: string): number | null {
  // The capital I of a Turkish keyboard becomes two characters here, but a plain "i" on the server.
  const typed = text.replace(EDGES, '').replaceAll('\u0130', 'i').toLowerCase()
  const clock = CLOCK.exec(typed)
  if (clock && clock[2] < '60') return total(clock[1], '', clock[2])
  const hours = HOURS.exec(typed)
  if (hours && (hours[1] || hours[2])) return total(hours[1], hours[2] ?? '', '')
  const minutes = MINUTES.exec(typed)
  if (minutes) return total('', '', minutes[1])
  const both = BOTH.exec(typed)
  if (both && (both[2].length === 1 || both[2] < '60')) return total(both[1], '', both[2])
  return null
}

/**
 * Reads a typed time such as "1:30", "1.5", "90m" or "1h 30m" and returns whole seconds. Gives null for blank text
 * and for everything the server refuses, such as "1:5", which can be 1:05 or 1:50.
 */
export function parseDuration(text: string): number | null {
  const seconds = readDuration(text)
  return seconds === null || seconds > MAX_SECONDS ? null : seconds
}

/**
 * Writes seconds the way the business writes time: "1:30", rounded to the nearest minute, or "1.50". Add up seconds
 * and format the sum. Three times 20 minutes is 1.00, but three times "0.33" is not.
 */
export function formatDuration(seconds: number, format: DurationFormat): string {
  const size = Number.isFinite(seconds) ? Math.abs(seconds) : 0
  // Both forms count in small whole units first, so that a value halfway between two never falls to the wrong side.
  const units = format === 'decimal' ? Math.floor((size + 18) / 36) : Math.floor((size + 30) / 60)
  const sign = seconds < 0 && units > 0 ? MINUS : ''
  if (format === 'decimal') return `${sign}${Math.floor(units / 100)}.${String(units % 100).padStart(2, '0')}`
  return `${sign}${Math.floor(units / 60)}:${String(units % 60).padStart(2, '0')}`
}

/**
 * Writes a running time as "1:24:07". Part seconds are cut off, so that a clock never shows a second that has not
 * passed yet.
 */
export function formatTicking(seconds: number): string {
  const whole = Number.isFinite(seconds) ? Math.floor(Math.abs(seconds)) : 0
  const sign = seconds < 0 && whole > 0 ? MINUS : ''
  const minutes = String(Math.floor(whole / 60) % 60).padStart(2, '0')
  return `${sign}${Math.floor(whole / 3600)}:${minutes}:${String(whole % 60).padStart(2, '0')}`
}
