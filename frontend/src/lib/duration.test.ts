//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import rows from '../../../backend/library/duration/testdata/parse.json?raw'
import { formatDuration, formatTicking, MAX_SECONDS, parseDuration, readDuration } from './duration'

/** One row of the file that the server's test reads too. */
interface Row {
  input: string
  seconds?: number
  error?: string
}

const ROWS: Row[] = JSON.parse(rows)

describe('parseDuration', () => {
  it('has rows of both kinds to read', () => {
    expect(ROWS.filter((row) => row.seconds !== undefined).length).toBeGreaterThan(30)
    expect(ROWS.filter((row) => row.error).length).toBeGreaterThan(30)
  })

  it.each(ROWS)('reads $input as the server does', ({ input, seconds }) => {
    expect(parseDuration(input)).toBe(seconds ?? null)
  })

  it('rounds half a second up, however many decimals are typed', () => {
    // 0.00013888… hours is half a second.
    expect(parseDuration('0.000138888888888888')).toBe(0)
    expect(parseDuration('0.000138888888888889')).toBe(1)
    expect(parseDuration('0.33333333333333333333333333333333')).toBe(1200)
  })

  it('drops the spaces that the server drops around a time, and no others', () => {
    expect(parseDuration('\u00a01:30\u2003')).toBe(5400)
    expect(parseDuration('\u00851:30\u0085')).toBe(5400)
    expect(parseDuration('1h\u00a030m')).toBeNull()
    expect(parseDuration('\ufeff1:30')).toBeNull()
  })

  it('reads the capital letters of a Turkish keyboard, as the server does', () => {
    expect(parseDuration('90M\u0130N')).toBe(5400)
  })

  it('takes 1,000 hours and not a second more', () => {
    expect(parseDuration('1000')).toBe(MAX_SECONDS)
    expect(parseDuration('1000.0003')).toBeNull()
  })
})

describe('readDuration', () => {
  it('tells a time that is too long from text that is no time', () => {
    expect(readDuration('1001')).toBe(3_603_600)
    expect(readDuration('99999999999999999999')).toBeGreaterThan(MAX_SECONDS)
    expect(readDuration('lunch')).toBeNull()
    expect(readDuration('')).toBeNull()
  })
})

describe('formatDuration', () => {
  it.each([
    [5400, '1:30'],
    [5430, '1:31'],
    [5429, '1:30'],
    [0, '0:00'],
    [29, '0:00'],
    [30, '0:01'],
    [3599, '1:00'],
    [360000, '100:00'],
    [-5400, '\u22121:30'],
    [-30, '\u22120:01'],
    [-29, '0:00'],
  ])('writes %i seconds as %s', (seconds, text) => {
    expect(formatDuration(seconds, 'hhmm')).toBe(text)
  })

  it.each([
    [5400, '1.50'],
    [1200, '0.33'],
    [2400, '0.67'],
    [18, '0.01'],
    [17, '0.00'],
    [0, '0.00'],
    [360000, '100.00'],
    [-5400, '\u22121.50'],
    [-18, '\u22120.01'],
    [-17, '0.00'],
  ])('writes %i seconds as %s in decimals', (seconds, text) => {
    expect(formatDuration(seconds, 'decimal')).toBe(text)
  })

  it('writes a total from its seconds and not from what is shown', () => {
    expect(formatDuration(1200 * 3, 'decimal')).toBe('1.00')
  })

  it('writes zero for a number that is none', () => {
    expect(formatDuration(Number.NaN, 'hhmm')).toBe('0:00')
  })
})

describe('formatTicking', () => {
  it.each([
    [0, '0:00:00'],
    [59.9, '0:00:59'],
    [3600, '1:00:00'],
    [5047, '1:24:07'],
    [360000, '100:00:00'],
    [-5, '\u22120:00:05'],
    [-0.5, '0:00:00'],
    [Number.NaN, '0:00:00'],
  ])('writes %d seconds as %s', (seconds, text) => {
    expect(formatTicking(seconds)).toBe(text)
  })
})
