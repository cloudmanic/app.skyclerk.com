//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

/**
 * Reads the day of an entry. The server keeps an entry's date as a moment in time, and every Skyclerk app
 * shows that moment as a day on the user's own calendar, so this does the same. A plain "2026-12-23" is
 * read as that day.
 */
export function parseDay(value: string | null | undefined): Date | null {
  if (!value) return null
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (plain) {
    const day = new Date(Number(plain[1]), Number(plain[2]) - 1, Number(plain[3]))
    // A day the calendar does not have, such as February 30, would roll over into the next month.
    return toDayString(day) === value ? day : null
  }
  const moment = parseMoment(value)
  return moment ? new Date(moment.getFullYear(), moment.getMonth(), moment.getDate()) : null
}

/**
 * Reads a moment the server sent, such as when an activity happened. Returns null for text that is no date.
 */
export function parseMoment(value: string | null | undefined): Date | null {
  if (!value) return null
  // Some browsers refuse a space between the date and the time, which the server sometimes sends.
  const date = new Date(value.replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T'))
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * Writes a day as "2026-12-23", the form the server and date inputs take.
 */
export function toDayString(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/**
 * Writes a picked day, such as "2026-12-23", as the moment the server stores for an entry. Noon on the
 * user's own clock is used, so the entry reads back as the same day here and in the other Skyclerk apps.
 * Returns null for text that is no day.
 */
export function toServerDate(day: string): string | null {
  const date = parseDay(day.slice(0, 10))
  if (!date) return null
  date.setHours(12)
  return date.toISOString()
}

/**
 * Says whether two dates fall on the same calendar day.
 */
export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/**
 * Says whether a date is today.
 */
export function isToday(date: Date, now: Date = new Date()): boolean {
  return isSameDay(date, now)
}

/**
 * Says whether a date is the day before today.
 */
export function isYesterday(date: Date, now: Date = new Date()): boolean {
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  return isSameDay(date, yesterday)
}

/** "Tue, Dec 29, 2026": a date as a form field shows it. */
export function formatDayLong(date: Date): string {
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

/** "Tue, Dec 29": the date at the top of a first screen. */
export function formatDayShort(date: Date): string {
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

/** "Dec 29, 2026": a date in running text. */
export function formatDate(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/** "Dec 29": a date in the second line of a row. The year is added when it is not this year. */
export function formatDateBrief(date: Date, now: Date = new Date()): string {
  if (date.getFullYear() === now.getFullYear()) return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return formatDate(date)
}

/** "11:30 AM": a time of day. */
export function formatTime(date: Date): string {
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

/** "Dec 29, 2026 at 11:30 AM": a moment in a history. */
export function formatMoment(date: Date): string {
  return `${formatDate(date)} at ${formatTime(date)}`
}

/** "December": the name of a date's month. */
export function monthName(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'long' })
}

/** "Wednesday, Dec 30": the day a page is about. The year is added when it is not this year. */
export function formatDayTitle(date: Date, now: Date = new Date(), weekday: 'long' | 'short' = 'long'): string {
  const year = date.getFullYear() === now.getFullYear() ? undefined : 'numeric'
  return date.toLocaleDateString('en-US', { weekday, month: 'short', day: 'numeric', year })
}

/**
 * Writes the days from one to another, such as a week: "Dec 21 – 27" or "Dec 28 – Jan 3". The year is added when
 * neither end is in this year.
 */
export function formatDaySpan(from: Date, to: Date, now: Date = new Date()): string {
  const isThisYear = [from, to].some((day) => day.getFullYear() === now.getFullYear())
  if (!isThisYear && from.getFullYear() !== to.getFullYear()) return `${formatDate(from)} – ${formatDate(to)}`
  const start = from.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const isOneMonth = from.getFullYear() === to.getFullYear() && from.getMonth() === to.getMonth()
  const end = isOneMonth ? String(to.getDate()) : to.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return `${start} – ${end}${isThisYear ? '' : `, ${to.getFullYear()}`}`
}

/**
 * Returns "Today", "Yesterday" or the brief date, for the second line of an activity row.
 */
export function relativeDay(date: Date, now: Date = new Date()): string {
  if (isToday(date, now)) return 'Today'
  if (isYesterday(date, now)) return 'Yesterday'
  return formatDateBrief(date, now)
}

/** The first day of a date's year. */
export function startOfYear(date: Date = new Date()): Date {
  return new Date(date.getFullYear(), 0, 1)
}

/** The first day of a date's month. */
export function startOfMonth(date: Date = new Date()): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1)
}

/** The last day of a date's month. */
export function endOfMonth(date: Date = new Date()): Date {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0)
}

/** The same day a number of months away, clamped to the first of that month. */
export function addMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, 1)
}

/** The day a business starts its week on. */
export type WeekStart = 'monday' | 'sunday'

/**
 * Returns the day a number of days away. It counts on the calendar, because a day on which the clocks change does
 * not have 24 hours.
 */
export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

/** The first day of a date's week. */
export function startOfWeek(date: Date, weekStart: WeekStart): Date {
  const passed = weekStart === 'sunday' ? date.getDay() : (date.getDay() + 6) % 7
  return addDays(date, -passed)
}

/** The last day of a date's week. */
export function endOfWeek(date: Date, weekStart: WeekStart): Date {
  return addDays(startOfWeek(date, weekStart), 6)
}

/** The seven days of a date's week, in order. */
export function weekDays(date: Date, weekStart: WeekStart): Date[] {
  const first = startOfWeek(date, weekStart)
  return Array.from({ length: 7 }, (_, index) => addDays(first, index))
}

/**
 * Returns the day a number of days away from a day such as "2027-01-01", in the same form. Text that is no day comes
 * back as it is.
 */
export function addDaysToDay(day: string, days: number): string {
  const date = parseDay(day)
  return date ? toDayString(addDays(date, days)) : day
}

/**
 * Counts the days from one day to another: 1 from today to tomorrow, and -1 the other way. Gives NaN for text that is
 * no day.
 */
export function daysBetween(fromDay: string, toDay: string): number {
  const [from, to] = [parseDay(fromDay), parseDay(toDay)].map((date) => {
    // In UTC the clocks never change, so there every day is equally long and the division has no rest.
    return date ? Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) : Number.NaN
  })
  return (to - from) / 86_400_000
}

/**
 * Returns the greeting for the hour of the day, as in "Good morning".
 */
export function greeting(now: Date = new Date()): string {
  const hour = now.getHours()
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
}
