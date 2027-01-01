//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addDays,
  addDaysToDay,
  addMonths,
  daysBetween,
  endOfMonth,
  endOfWeek,
  formatDate,
  formatDateBrief,
  formatDayLong,
  formatDayShort,
  formatDaySpan,
  formatDayTitle,
  formatMoment,
  formatTime,
  greeting,
  isSameDay,
  isToday,
  isYesterday,
  monthName,
  parseDay,
  parseMoment,
  relativeDay,
  startOfMonth,
  startOfWeek,
  startOfYear,
  toDayString,
  toServerDate,
  weekDays,
} from './dates'

/** Returns the year, month, day and time of day of a date on this computer's own clock. */
function parts(date: Date | null): number[] {
  if (!date) return []
  return [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes()]
}

// Days where clocks change somewhere in the world, the ends of years and a leap day.
const TRICKY_DAYS = ['2026-01-01', '2026-03-08', '2026-03-29', '2026-10-25', '2026-11-01', '2026-12-31', '2027-01-01', '2028-02-29']

describe('parseDay', () => {
  it('reads a plain day as that day on the user\'s own calendar', () => {
    expect(parts(parseDay('2026-12-23'))).toEqual([2026, 12, 23, 0, 0])
    expect(parts(parseDay('2026-01-01'))).toEqual([2026, 1, 1, 0, 0])
  })

  it('reads a moment as the day it falls on here, whatever the time of day', () => {
    expect(parts(parseDay(new Date(2026, 11, 23, 15, 30).toISOString()))).toEqual([2026, 12, 23, 0, 0])
    expect(parts(parseDay(new Date(2026, 11, 23, 0, 5).toISOString()))).toEqual([2026, 12, 23, 0, 0])
    expect(parts(parseDay(new Date(2026, 11, 23, 23, 55).toISOString()))).toEqual([2026, 12, 23, 0, 0])
  })

  it('gives nothing for a missing value or text that is no date', () => {
    expect(parseDay(null)).toBeNull()
    expect(parseDay(undefined)).toBeNull()
    expect(parseDay('')).toBeNull()
    expect(parseDay('not a date')).toBeNull()
  })

  it.each(['2026-02-30', '2026-13-01', '2026-00-10', '2026-04-31', '2027-02-29'])('gives nothing for %s, a day the calendar does not have', (day) => {
    expect(parseDay(day)).toBeNull()
  })

  it('knows a leap day', () => {
    expect(parts(parseDay('2028-02-29'))).toEqual([2028, 2, 29, 0, 0])
  })
})

describe('parseMoment', () => {
  it('reads a moment with its time zone', () => {
    expect(parseMoment('2026-12-23T08:30:00Z')?.getTime()).toBe(Date.UTC(2026, 11, 23, 8, 30))
    expect(parseMoment('2026-12-23T08:30:00+02:00')?.getTime()).toBe(Date.UTC(2026, 11, 23, 6, 30))
  })

  it('reads a moment written with a space between the date and the time', () => {
    expect(parseMoment('2026-12-23 08:30:00+00:00')?.getTime()).toBe(Date.UTC(2026, 11, 23, 8, 30))
    expect(parts(parseMoment('2026-12-23 08:30:00'))).toEqual([2026, 12, 23, 8, 30])
  })

  it('gives nothing for a missing value or text that is no date', () => {
    expect(parseMoment(null)).toBeNull()
    expect(parseMoment(undefined)).toBeNull()
    expect(parseMoment('')).toBeNull()
    expect(parseMoment('soon')).toBeNull()
  })
})

describe('toDayString', () => {
  it('writes the day with two digits for the month and the day', () => {
    expect(toDayString(new Date(2026, 0, 5))).toBe('2026-01-05')
    expect(toDayString(new Date(2026, 11, 23))).toBe('2026-12-23')
  })

  it('writes the day on this computer\'s calendar, at any time of day', () => {
    expect(toDayString(new Date(2026, 11, 23, 0, 0))).toBe('2026-12-23')
    expect(toDayString(new Date(2026, 11, 23, 23, 59))).toBe('2026-12-23')
  })

  it.each(TRICKY_DAYS)('gives back %s after it was read', (day) => {
    const date = parseDay(day)
    expect(date).not.toBeNull()
    expect(toDayString(date!)).toBe(day)
  })
})

describe('toServerDate', () => {
  it.each(TRICKY_DAYS)('stores %s as a moment that reads back as the same day', (day) => {
    const stored = toServerDate(day)
    expect(stored).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    expect(toDayString(parseDay(stored)!)).toBe(day)
  })

  it('uses noon on the user\'s own clock, far from both ends of the day', () => {
    expect(parts(new Date(toServerDate('2026-12-23')!))).toEqual([2026, 12, 23, 12, 0])
  })

  it('takes the day from the front of a longer text', () => {
    expect(parts(new Date(toServerDate('2026-12-23T00:00:00')!))).toEqual([2026, 12, 23, 12, 0])
  })

  it('gives nothing for text that is no day', () => {
    expect(toServerDate('')).toBeNull()
    expect(toServerDate('not a day')).toBeNull()
    expect(toServerDate('2026-02-30')).toBeNull()
  })
})

describe('isSameDay, isToday and isYesterday', () => {
  it('compares the day and not the time', () => {
    expect(isSameDay(new Date(2026, 11, 29, 0, 1), new Date(2026, 11, 29, 23, 59))).toBe(true)
    expect(isSameDay(new Date(2026, 11, 29, 23, 59), new Date(2026, 11, 30, 0, 0))).toBe(false)
    expect(isSameDay(new Date(2026, 11, 29), new Date(2025, 11, 29))).toBe(false)
    expect(isSameDay(new Date(2026, 10, 29), new Date(2026, 11, 29))).toBe(false)
  })

  it('knows today', () => {
    const now = new Date(2026, 11, 29, 14)
    expect(isToday(new Date(2026, 11, 29, 1), now)).toBe(true)
    expect(isToday(new Date(2026, 11, 28, 23), now)).toBe(false)
    expect(isToday(new Date())).toBe(true)
  })

  it('knows yesterday, also across the start of a month and of a year', () => {
    expect(isYesterday(new Date(2026, 11, 28, 23), new Date(2026, 11, 29, 0, 30))).toBe(true)
    expect(isYesterday(new Date(2026, 11, 29), new Date(2026, 11, 29))).toBe(false)
    expect(isYesterday(new Date(2026, 11, 27), new Date(2026, 11, 29))).toBe(false)
    expect(isYesterday(new Date(2026, 1, 28), new Date(2026, 2, 1))).toBe(true)
    expect(isYesterday(new Date(2026, 11, 31), new Date(2027, 0, 1))).toBe(true)
    expect(isYesterday(new Date())).toBe(false)
  })
})

describe('the ways a date is written', () => {
  const day = new Date(2026, 11, 29, 11, 30)

  it('writes the long form of a form field', () => {
    expect(formatDayLong(day)).toBe('Tue, Dec 29, 2026')
  })

  it('writes the short form at the top of a first screen', () => {
    expect(formatDayShort(day)).toBe('Tue, Dec 29')
  })

  it('writes a date in running text', () => {
    expect(formatDate(day)).toBe('Dec 29, 2026')
    expect(formatDate(new Date(2026, 0, 5))).toBe('Jan 5, 2026')
  })

  it('leaves the year out of a brief date only when it is this year', () => {
    expect(formatDateBrief(day, new Date(2026, 0, 1))).toBe('Dec 29')
    expect(formatDateBrief(day, new Date(2027, 0, 1))).toBe('Dec 29, 2026')
  })

  it('writes the time of day on a twelve-hour clock', () => {
    expect(formatTime(day)).toMatch(/^11:30\sAM$/)
    expect(formatTime(new Date(2026, 11, 29, 0, 5))).toMatch(/^12:05\sAM$/)
    expect(formatTime(new Date(2026, 11, 29, 13, 7))).toMatch(/^1:07\sPM$/)
  })

  it('writes a moment as a date and a time', () => {
    expect(formatMoment(day)).toMatch(/^Dec 29, 2026 at 11:30\sAM$/)
  })

  it('names the month', () => {
    expect(monthName(day)).toBe('December')
    expect(monthName(new Date(2026, 1, 1))).toBe('February')
  })
})

describe('relativeDay', () => {
  const now = new Date(2026, 11, 29, 9)

  it('says Today and Yesterday', () => {
    expect(relativeDay(new Date(2026, 11, 29, 23), now)).toBe('Today')
    expect(relativeDay(new Date(2026, 11, 28, 1), now)).toBe('Yesterday')
  })

  it('writes the brief date for anything older', () => {
    expect(relativeDay(new Date(2026, 11, 27), now)).toBe('Dec 27')
    expect(relativeDay(new Date(2025, 11, 27), now)).toBe('Dec 27, 2025')
  })

  it('writes the brief date for a day that is still to come', () => {
    expect(relativeDay(new Date(2026, 11, 30), now)).toBe('Dec 30')
  })
})

describe('the starts and ends of periods', () => {
  it('finds the first day of the year', () => {
    expect(parts(startOfYear(new Date(2026, 6, 15, 10)))).toEqual([2026, 1, 1, 0, 0])
  })

  it('finds the first and the last day of the month', () => {
    expect(parts(startOfMonth(new Date(2026, 6, 15, 10)))).toEqual([2026, 7, 1, 0, 0])
    expect(parts(endOfMonth(new Date(2026, 6, 15, 10)))).toEqual([2026, 7, 31, 0, 0])
    expect(parts(endOfMonth(new Date(2026, 1, 3)))).toEqual([2026, 2, 28, 0, 0])
    expect(parts(endOfMonth(new Date(2028, 1, 3)))).toEqual([2028, 2, 29, 0, 0])
    expect(parts(endOfMonth(new Date(2026, 11, 3)))).toEqual([2026, 12, 31, 0, 0])
  })

  it('moves by months to the first of the month, across years', () => {
    expect(parts(addMonths(new Date(2026, 0, 31), 1))).toEqual([2026, 2, 1, 0, 0])
    expect(parts(addMonths(new Date(2026, 11, 15), 1))).toEqual([2027, 1, 1, 0, 0])
    expect(parts(addMonths(new Date(2026, 0, 15), -1))).toEqual([2025, 12, 1, 0, 0])
    expect(parts(addMonths(new Date(2026, 5, 15), 0))).toEqual([2026, 6, 1, 0, 0])
    expect(parts(addMonths(new Date(2026, 5, 15), -18))).toEqual([2024, 12, 1, 0, 0])
  })

  it('uses today when no date is given', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 6, 15, 10))
    expect(parts(startOfYear())).toEqual([2026, 1, 1, 0, 0])
    expect(parts(startOfMonth())).toEqual([2026, 7, 1, 0, 0])
    expect(parts(endOfMonth())).toEqual([2026, 7, 31, 0, 0])
  })
})

describe('formatDayTitle', () => {
  const now = new Date(2026, 11, 31)

  it('names the day, and its year when it is not this year', () => {
    expect(formatDayTitle(new Date(2026, 11, 30), now)).toBe('Wednesday, Dec 30')
    expect(formatDayTitle(new Date(2027, 0, 1), now)).toBe('Friday, Jan 1, 2027')
  })

  it('can shorten the weekday', () => {
    expect(formatDayTitle(new Date(2026, 11, 30), now, 'short')).toBe('Wed, Dec 30')
  })
})

describe('formatDaySpan', () => {
  const now = new Date(2026, 11, 31)

  it.each([
    ['in one month', [2026, 11, 21], [2026, 11, 27], 'Dec 21 – 27'],
    ['over two months', [2026, 10, 30], [2026, 11, 6], 'Nov 30 – Dec 6'],
    ['out of this year', [2026, 11, 28], [2027, 0, 3], 'Dec 28 – Jan 3'],
    ['into this year', [2025, 11, 29], [2026, 0, 4], 'Dec 29 – Jan 4'],
    ['in another year', [2025, 5, 1], [2025, 5, 7], 'Jun 1 – 7, 2025'],
    ['in another year, over two months', [2025, 5, 30], [2025, 6, 6], 'Jun 30 – Jul 6, 2025'],
    ['between two other years', [2024, 11, 30], [2025, 0, 5], 'Dec 30, 2024 – Jan 5, 2025'],
    ['in the same month of two years', [2024, 11, 1], [2025, 11, 1], 'Dec 1, 2024 – Dec 1, 2025'],
  ])('writes days %s', (_, from, to, text) => {
    const [start, end] = [from, to].map(([year, month, day]) => new Date(year, month, day))
    expect(formatDaySpan(start, end, now)).toBe(text)
  })
})

describe('counting days', () => {
  // Clocks change at 2 in the morning here: on March 14, 2027 the day has 23 hours, and on November 7 it has 25.
  beforeEach(() => vi.stubEnv('TZ', 'America/Los_Angeles'))
  afterEach(() => vi.unstubAllEnvs())

  it('runs in a zone where the clocks change', () => {
    expect(new Date(2027, 2, 15).getTime() - new Date(2027, 2, 14).getTime()).toBe(23 * 3_600_000)
    expect(new Date(2027, 10, 8).getTime() - new Date(2027, 10, 7).getTime()).toBe(25 * 3_600_000)
  })

  it('adds days over both changes of the clocks, and always gives the start of a day', () => {
    expect(parts(addDays(new Date(2027, 2, 13), 1))).toEqual([2027, 3, 14, 0, 0])
    expect(parts(addDays(new Date(2027, 2, 14), 1))).toEqual([2027, 3, 15, 0, 0])
    expect(parts(addDays(new Date(2027, 10, 7), 1))).toEqual([2027, 11, 8, 0, 0])
    expect(parts(addDays(new Date(2027, 10, 8), -1))).toEqual([2027, 11, 7, 0, 0])
    expect(parts(addDays(new Date(2027, 10, 7, 23, 30), 1))).toEqual([2027, 11, 8, 0, 0])
  })

  it('adds days to a day that is written out', () => {
    expect(addDaysToDay('2027-01-01', 1)).toBe('2027-01-02')
    expect(addDaysToDay('2027-01-01', -1)).toBe('2026-12-31')
    expect(addDaysToDay('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDaysToDay('2027-03-13', 2)).toBe('2027-03-15')
    expect(addDaysToDay('2027-11-06', 2)).toBe('2027-11-08')
    expect(addDaysToDay('no day', 1)).toBe('no day')
  })

  it('counts the days between two days, both ways', () => {
    expect(daysBetween('2026-12-30', '2027-01-03')).toBe(4)
    expect(daysBetween('2027-01-03', '2026-12-30')).toBe(-4)
    expect(daysBetween('2027-01-01', '2027-01-01')).toBe(0)
    expect(daysBetween('2027-03-13', '2027-03-15')).toBe(2)
    expect(daysBetween('2027-11-08', '2027-11-06')).toBe(-2)
    expect(daysBetween('2027-01-01', '2028-01-01')).toBe(365)
    expect(daysBetween('no day', '2027-01-01')).toBeNaN()
  })

  it.each([
    ['monday', [2026, 11, 30], '2026-12-28', '2027-01-03'],
    ['sunday', [2026, 11, 30], '2026-12-27', '2027-01-02'],
    ['monday', [2027, 0, 3], '2026-12-28', '2027-01-03'],
    ['sunday', [2027, 0, 3], '2027-01-03', '2027-01-09'],
    ['monday', [2027, 2, 14], '2027-03-08', '2027-03-14'],
    ['sunday', [2027, 10, 7], '2027-11-07', '2027-11-13'],
  ] as const)('finds the week that starts on %s around %j', (weekStart, [year, month, day], first, last) => {
    const date = new Date(year, month, day, 15, 30)
    expect(toDayString(startOfWeek(date, weekStart))).toBe(first)
    expect(toDayString(endOfWeek(date, weekStart))).toBe(last)
    expect(parts(startOfWeek(date, weekStart)).slice(3)).toEqual([0, 0])
  })

  it('lists the seven days of a week over New Year', () => {
    const days = weekDays(new Date(2027, 0, 1), 'monday').map(toDayString)
    expect(days).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'])
  })

  it('lists each day once in the weeks where the clocks change', () => {
    expect(weekDays(new Date(2027, 2, 14), 'sunday').map(toDayString)).toEqual(['2027-03-14', '2027-03-15', '2027-03-16', '2027-03-17', '2027-03-18', '2027-03-19', '2027-03-20'])
    expect(new Set(weekDays(new Date(2027, 10, 7), 'sunday').map(toDayString)).size).toBe(7)
  })
})

describe('greeting', () => {
  it.each([
    [0, 'Good morning'],
    [11, 'Good morning'],
    [12, 'Good afternoon'],
    [17, 'Good afternoon'],
    [18, 'Good evening'],
    [23, 'Good evening'],
  ])('at %d o\'clock says %s', (hour, words) => {
    expect(greeting(new Date(2026, 11, 29, hour, 30))).toBe(words)
  })

  it('reads the clock when no time is given', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 29, 19))
    expect(greeting()).toBe('Good evening')
  })
})
