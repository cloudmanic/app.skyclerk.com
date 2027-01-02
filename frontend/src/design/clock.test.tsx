//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clockOffset, liveSeconds, TimerClock, type TimerClockProps } from './clock'

const NOW = new Date('2026-12-30T10:00:00.000Z')

/** Returns a moment a number of milliseconds before now, as the server writes it. */
function ago(ms: number): string {
  return new Date(NOW.getTime() - ms).toISOString()
}

/** Lets time pass, with everything that is drawn in it. */
function pass(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

/** Hides the tab or shows it again. */
function setHidden(hidden: boolean) {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden)
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

/** Returns what the clock shows, and checks that a screen reader gets the same. */
function shown(): string | null {
  const clock = screen.getByRole('timer')
  expect(clock).toHaveAccessibleName(clock.textContent ?? '')
  return clock.textContent
}

/** Draws a clock. */
function clock(props: Partial<TimerClockProps> = {}) {
  return render(<TimerClock seconds={0} startedAt={null} {...props} />)
}

describe('clockOffset', () => {
  it('says how far the server is ahead', () => {
    expect(clockOffset('2026-12-30T10:00:05Z', NOW.getTime())).toBe(5000)
    expect(clockOffset('2026-12-30T01:59:58-08:00', NOW.getTime())).toBe(-2000)
  })

  it('takes this moment when it is not told when the reply came', () => {
    vi.useFakeTimers({ now: NOW })
    expect(clockOffset('2026-12-30T10:01:00Z')).toBe(60_000)
  })

  it('is nothing for text that is no time', () => {
    expect(clockOffset('', NOW.getTime())).toBe(0)
  })
})

describe('liveSeconds', () => {
  it('adds the whole seconds of this run to those before it', () => {
    expect(liveSeconds(60, ago(1999), NOW.getTime())).toBe(61)
    expect(liveSeconds(60, ago(2000), NOW.getTime())).toBe(62)
  })

  it('never goes under what was counted before', () => {
    expect(liveSeconds(60, ago(-90_000), NOW.getTime())).toBe(60)
  })

  it('gives a stopped clock its own seconds', () => {
    expect(liveSeconds(60, null, NOW.getTime())).toBe(60)
    expect(liveSeconds(60, 'no time', NOW.getTime())).toBe(60)
  })
})

describe('TimerClock', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW })
  })

  it('moves each second', () => {
    clock({ seconds: 3600, startedAt: ago(1_447_000) })
    expect(shown()).toBe('1:24:07')
    pass(1000)
    expect(shown()).toBe('1:24:08')
    pass(1000)
    expect(shown()).toBe('1:24:09')
  })

  it('moves at the whole seconds of its own run', () => {
    clock({ startedAt: ago(700) })
    expect(shown()).toBe('0:00:00')
    pass(299)
    expect(shown()).toBe('0:00:00')
    pass(1)
    expect(shown()).toBe('0:00:01')
    pass(999)
    expect(shown()).toBe('0:00:01')
    pass(1)
    expect(shown()).toBe('0:00:02')
  })

  it('is right at the next tick after the computer slept for an hour', () => {
    clock({ startedAt: ago(10_000) })
    vi.setSystemTime(NOW.getTime() + 3_600_000)
    pass(1000)
    expect(shown()).toBe('1:00:11')
  })

  it('counts with the clock of the server', () => {
    clock({ startedAt: ago(0), offsetMs: 5000 })
    expect(shown()).toBe('0:00:05')
    pass(1000)
    expect(shown()).toBe('0:00:06')
  })

  it('never goes under the seconds it had, and starts to move when its run begins', () => {
    clock({ seconds: 90, startedAt: ago(-2500) })
    expect(shown()).toBe('0:01:30')
    pass(3499)
    expect(shown()).toBe('0:01:30')
    pass(1)
    expect(shown()).toBe('0:01:31')
  })

  it('stops while the tab is hidden and is right at once when it is back', () => {
    clock({ startedAt: ago(0) })
    setHidden(true)
    expect(vi.getTimerCount()).toBe(0)
    pass(60_000)
    setHidden(false)
    expect(shown()).toBe('0:01:00')
    pass(1000)
    expect(shown()).toBe('0:01:01')
  })

  it('ticks once a second without the server\'s time, when the offset is no number', () => {
    clock({ seconds: 60, startedAt: ago(0), offsetMs: Number.NaN })
    expect(shown()).toBe('0:01:00')
    pass(999)
    expect(shown()).toBe('0:01:00')
    pass(1)
    expect(shown()).toBe('0:01:01')
  })

  it('sets no timer when it is stopped, and leaves none behind', () => {
    const { rerender, unmount } = clock({ seconds: 5047 })
    expect(shown()).toBe('1:24:07')
    expect(vi.getTimerCount()).toBe(0)
    rerender(<TimerClock seconds={5047} startedAt={ago(0)} />)
    expect(vi.getTimerCount()).toBe(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('draws nothing around it again', () => {
    const drawn = vi.fn()

    /** A screen with a clock in it that counts how often it is drawn. */
    function Around() {
      drawn()
      return <TimerClock seconds={0} startedAt={ago(0)} />
    }

    render(<Around />)
    const before = drawn.mock.calls.length
    for (let tick = 1; tick <= 10; tick++) pass(1000)
    expect(shown()).toBe('0:00:10')
    expect(drawn).toHaveBeenCalledTimes(before)
  })

  it('is a timer that a screen reader does not read out every second', () => {
    clock()
    expect(screen.getByRole('timer')).toHaveAttribute('aria-live', 'off')
  })

  it('comes in two sizes, with digits of one width', () => {
    const { rerender } = clock()
    const row = screen.getByRole('timer').className
    rerender(<TimerClock seconds={0} startedAt={null} size="figure" />)
    expect(screen.getByRole('timer').className).not.toBe(row)
    const digits = [...screen.getByRole('timer').querySelectorAll('span')].filter((cell) => /^\d$/.test(cell.textContent ?? ''))
    expect(digits).toHaveLength(5)
    expect(new Set(digits.map((cell) => cell.className)).size).toBe(1)
  })
})
