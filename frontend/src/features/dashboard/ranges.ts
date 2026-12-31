//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { formatDate, parseDay, toDayString } from '../../lib/dates'

/** The first and the last day of a report, written as "2026-12-23". Both days are part of the report. */
export interface DayRange {
  start: string
  end: string
}

/** A range of days that is one click away, so most reports need no calendar. */
export type Preset = 'this-month' | 'last-month' | 'this-year' | 'last-year'

/** The quick ranges in the order the row shows them. */
export const PRESETS: Preset[] = ['this-month', 'last-month', 'this-year', 'last-year']

/**
 * Returns the days a quick range stands for. A month or year that is still running ends today, so a report
 * never promises days that have not happened.
 */
export function presetRange(preset: Preset, today: Date = new Date()): DayRange {
  const year = today.getFullYear()
  const month = today.getMonth()
  if (preset === 'this-month') return { start: toDayString(new Date(year, month, 1)), end: toDayString(today) }
  // Day 0 of a month is the last day of the month before it, whatever its length.
  if (preset === 'last-month') return { start: toDayString(new Date(year, month - 1, 1)), end: toDayString(new Date(year, month, 0)) }
  if (preset === 'this-year') return { start: toDayString(new Date(year, 0, 1)), end: toDayString(today) }
  return { start: toDayString(new Date(year - 1, 0, 1)), end: toDayString(new Date(year - 1, 11, 31)) }
}

/**
 * Returns the word the row shows for a quick range: the month or the year it stands for, such as "Dec" or
 * "2026", which says more in less room than "This month".
 */
export function presetLabel(preset: Preset, today: Date = new Date()): string {
  const start = parseDay(presetRange(preset, today).start) ?? today
  if (preset === 'this-month' || preset === 'last-month') return start.toLocaleDateString('en-US', { month: 'short' })
  return String(start.getFullYear())
}

/**
 * Returns the quick range a range of days is, if it is one. The row circles that word.
 */
export function presetOf(range: DayRange, today: Date = new Date()): Preset | null {
  return PRESETS.find((preset) => sameRange(presetRange(preset, today), range)) ?? null
}

/**
 * Says whether two ranges cover the same days.
 */
export function sameRange(a: DayRange, b: DayRange): boolean {
  return a.start === b.start && a.end === b.end
}

/**
 * Says whether text is a real day written as "2026-12-23". "2026-02-30" is not one.
 */
export function isDay(text: string | null | undefined): text is string {
  if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const date = parseDay(text)
  return date !== null && toDayString(date) === text
}

/**
 * Returns the range a report opens with: this year so far.
 */
export function defaultRange(today: Date = new Date()): DayRange {
  return presetRange('this-year', today)
}

/**
 * Moves the first day. A start after the end takes the end along, so the range is never backwards.
 */
export function withStart(range: DayRange, day: string): DayRange {
  if (!isDay(day)) return range
  return { start: day, end: range.end < day ? day : range.end }
}

/**
 * Moves the last day. An end before the start takes the start along.
 */
export function withEnd(range: DayRange, day: string): DayRange {
  if (!isDay(day)) return range
  return { start: range.start > day ? day : range.start, end: day }
}

/**
 * Reads the range from an address. Missing or broken days fall back to this year so far, and a range written
 * backwards is read as its first day alone, so a pasted link never shows a silent empty report.
 */
export function readRange(params: URLSearchParams, today: Date = new Date()): DayRange {
  const fallback = defaultRange(today)
  const start = params.get('start')
  const end = params.get('end')
  const range = { start: isDay(start) ? start : fallback.start, end: isDay(end) ? end : fallback.end }
  return range.end < range.start ? { start: range.start, end: range.start } : range
}

/**
 * Writes the range into an address and returns the new query. A day that is the default is left out, so the
 * plain address keeps meaning "this year so far" on whatever day it is opened.
 */
export function writeRange(params: URLSearchParams, range: DayRange, today: Date = new Date()): URLSearchParams {
  const next = new URLSearchParams(params)
  const fallback = defaultRange(today)
  if (range.start === fallback.start) next.delete('start')
  else next.set('start', range.start)
  if (range.end === fallback.end) next.delete('end')
  else next.set('end', range.end)
  return next
}

/**
 * Writes a range as "Jan 1, 2026 – Dec 24, 2026", for the head of a report.
 */
export function rangeText(range: DayRange): string {
  const start = parseDay(range.start)
  const end = parseDay(range.end)
  if (!start || !end) return ''
  return `${formatDate(start)} – ${formatDate(end)}`
}
