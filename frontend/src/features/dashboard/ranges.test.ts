//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultRange, isDay, presetLabel, presetOf, presetRange, PRESETS, rangeText, readRange, sameRange, withEnd, withStart, writeRange } from './ranges'

/** Puts the clock back where the test run started, so one test's time zone never leaks into the next. */
afterEach(() => {
  vi.unstubAllEnvs()
})

describe('presetRange', () => {
  const today = new Date(2026, 11, 29)

  it('ends a running month and a running year today', () => {
    expect(presetRange('this-month', today)).toEqual({ start: '2026-12-01', end: '2026-12-29' })
    expect(presetRange('this-year', today)).toEqual({ start: '2026-01-01', end: '2026-12-29' })
  })

  it('covers the whole of the month and the year before', () => {
    expect(presetRange('last-month', today)).toEqual({ start: '2026-11-01', end: '2026-11-30' })
    expect(presetRange('last-year', today)).toEqual({ start: '2025-01-01', end: '2025-12-31' })
  })

  it('goes back over the turn of the year in January', () => {
    expect(presetRange('last-month', new Date(2027, 0, 5))).toEqual({ start: '2026-12-01', end: '2026-12-31' })
    expect(presetRange('this-month', new Date(2027, 0, 1))).toEqual({ start: '2027-01-01', end: '2027-01-01' })
    expect(presetRange('this-year', new Date(2027, 0, 1))).toEqual({ start: '2027-01-01', end: '2027-01-01' })
  })

  it('knows how long February is', () => {
    expect(presetRange('last-month', new Date(2028, 2, 31))).toEqual({ start: '2028-02-01', end: '2028-02-29' })
    expect(presetRange('last-month', new Date(2027, 2, 31))).toEqual({ start: '2027-02-01', end: '2027-02-28' })
    expect(presetRange('this-month', new Date(2028, 1, 29))).toEqual({ start: '2028-02-01', end: '2028-02-29' })
  })

  it('does not skip a short month from the last day of a long one', () => {
    expect(presetRange('last-month', new Date(2026, 4, 31))).toEqual({ start: '2026-04-01', end: '2026-04-30' })
  })

  it.each(['Pacific/Auckland', 'America/Los_Angeles', 'Asia/Kolkata', 'UTC'])('uses the calendar on the wall in %s', (zone) => {
    vi.stubEnv('TZ', zone)
    // A minute before midnight on New Year's Eve is still the old year wherever the reader is.
    const late = new Date(2026, 11, 31, 23, 59)
    expect(presetRange('this-year', late)).toEqual({ start: '2026-01-01', end: '2026-12-31' })
    expect(presetRange('this-month', new Date(2027, 0, 1, 0, 1))).toEqual({ start: '2027-01-01', end: '2027-01-01' })
    expect(presetRange('last-year', late)).toEqual({ start: '2025-01-01', end: '2025-12-31' })
  })
})

describe('presetLabel', () => {
  it('names the month or the year a quick range stands for', () => {
    const today = new Date(2026, 11, 29)
    expect(PRESETS.map((preset) => presetLabel(preset, today))).toEqual(['Dec', 'Nov', '2026', '2025'])
    expect(PRESETS.map((preset) => presetLabel(preset, new Date(2027, 0, 2)))).toEqual(['Jan', 'Dec', '2027', '2026'])
  })
})

describe('presetOf and sameRange', () => {
  const today = new Date(2026, 11, 29)

  it('finds the quick range that covers the same days', () => {
    expect(presetOf({ start: '2026-01-01', end: '2026-12-29' }, today)).toBe('this-year')
    expect(presetOf({ start: '2026-11-01', end: '2026-11-30' }, today)).toBe('last-month')
    expect(presetOf({ start: '2025-01-01', end: '2025-12-31' }, today)).toBe('last-year')
  })

  it('finds none for days of the reader’s own choosing', () => {
    expect(presetOf({ start: '2026-01-02', end: '2026-12-29' }, today)).toBeNull()
  })

  it('picks the month on the first of January, when the month and the year are the same day', () => {
    expect(presetOf({ start: '2027-01-01', end: '2027-01-01' }, new Date(2027, 0, 1))).toBe('this-month')
  })

  it('compares both ends', () => {
    expect(sameRange({ start: 'a', end: 'b' }, { start: 'a', end: 'b' })).toBe(true)
    expect(sameRange({ start: 'a', end: 'b' }, { start: 'a', end: 'c' })).toBe(false)
  })
})

describe('isDay', () => {
  it('takes a real day', () => {
    expect(isDay('2026-12-29')).toBe(true)
    expect(isDay('2028-02-29')).toBe(true)
  })

  it('refuses days that do not exist and other text', () => {
    expect(isDay('2027-02-29')).toBe(false)
    expect(isDay('2026-13-01')).toBe(false)
    expect(isDay('2026-04-31')).toBe(false)
    expect(isDay('12/29/2026')).toBe(false)
    expect(isDay('2026-12-29T00:00:00Z')).toBe(false)
    expect(isDay('')).toBe(false)
    expect(isDay(null)).toBe(false)
    expect(isDay(undefined)).toBe(false)
  })
})

describe('withStart and withEnd', () => {
  const range = { start: '2026-03-01', end: '2026-03-31' }

  it('moves one end and keeps the other', () => {
    expect(withStart(range, '2026-02-01')).toEqual({ start: '2026-02-01', end: '2026-03-31' })
    expect(withEnd(range, '2026-04-15')).toEqual({ start: '2026-03-01', end: '2026-04-15' })
  })

  it('takes the other end along, so the range is never backwards', () => {
    expect(withStart(range, '2026-05-10')).toEqual({ start: '2026-05-10', end: '2026-05-10' })
    expect(withEnd(range, '2026-01-10')).toEqual({ start: '2026-01-10', end: '2026-01-10' })
  })

  it('ignores text that is no day', () => {
    expect(withStart(range, 'soon')).toEqual(range)
    expect(withEnd(range, '')).toEqual(range)
  })
})

describe('readRange and writeRange', () => {
  const today = new Date(2026, 11, 29)

  it('opens on this year so far', () => {
    expect(defaultRange(today)).toEqual({ start: '2026-01-01', end: '2026-12-29' })
    expect(readRange(new URLSearchParams(''), today)).toEqual({ start: '2026-01-01', end: '2026-12-29' })
  })

  it('reads the days in the address', () => {
    expect(readRange(new URLSearchParams('start=2025-01-01&end=2025-12-31'), today)).toEqual({ start: '2025-01-01', end: '2025-12-31' })
    expect(readRange(new URLSearchParams('start=2026-06-01'), today)).toEqual({ start: '2026-06-01', end: '2026-12-29' })
  })

  it('falls back for a day that is broken', () => {
    expect(readRange(new URLSearchParams('start=nope&end=2026-02-30'), today)).toEqual({ start: '2026-01-01', end: '2026-12-29' })
  })

  it('reads a range written backwards as its first day', () => {
    expect(readRange(new URLSearchParams('start=2026-06-10&end=2026-06-01'), today)).toEqual({ start: '2026-06-10', end: '2026-06-10' })
    expect(readRange(new URLSearchParams('start=2027-03-01'), today)).toEqual({ start: '2027-03-01', end: '2027-03-01' })
  })

  it('leaves the default days out of the address and keeps what else is there', () => {
    const params = new URLSearchParams('report=label&start=2020-01-01')
    expect(writeRange(params, { start: '2026-01-01', end: '2026-12-29' }, today).toString()).toBe('report=label')
    expect(writeRange(params, { start: '2026-11-01', end: '2026-11-30' }, today).toString()).toBe('report=label&start=2026-11-01&end=2026-11-30')
    expect(writeRange(params, { start: '2026-01-01', end: '2026-06-30' }, today).toString()).toBe('report=label&end=2026-06-30')
    // The address it was given is not changed.
    expect(params.toString()).toBe('report=label&start=2020-01-01')
  })

  it('reads back what it wrote', () => {
    const range = { start: '2024-02-29', end: '2025-02-28' }
    expect(readRange(writeRange(new URLSearchParams(), range, today), today)).toEqual(range)
  })
})

describe('rangeText', () => {
  it('writes both days out', () => {
    expect(rangeText({ start: '2026-01-01', end: '2026-12-29' })).toBe('Jan 1, 2026 – Dec 29, 2026')
  })

  it('is empty for days it cannot read', () => {
    expect(rangeText({ start: '', end: '2026-12-29' })).toBe('')
  })

  it.each(['Pacific/Kiritimati', 'Pacific/Pago_Pago'])('does not slip a day in %s', (zone) => {
    vi.stubEnv('TZ', zone)
    expect(rangeText({ start: '2026-01-01', end: '2026-12-31' })).toBe('Jan 1, 2026 – Dec 31, 2026')
  })
})
