//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useCallback, useSyncExternalStore } from 'react'
import { parseMoment } from '../lib/dates'
import { formatTicking } from '../lib/duration'
import { FigureCells } from './marks'

export interface TimerClockProps {
  /** The seconds that were counted before this run. */
  seconds: number
  /** When this run started, as RFC 3339. Null is a stopped clock. */
  startedAt: string | null
  /** The server's time minus this computer's time, in milliseconds. `clockOffset` works it out. */
  offsetMs?: number
  /** `figure` is for a screen that is about the clock. */
  size?: 'row' | 'figure'
}

/**
 * Returns how far the server's clock is ahead of this computer's, in milliseconds. Pass the `server_time` of a reply,
 * and when the reply came if that was not just now. Text that is no time gives 0.
 */
export function clockOffset(serverTime: string, receivedAt: number = Date.now()): number {
  const server = parseMoment(serverTime)
  return server ? server.getTime() - receivedAt : 0
}

/**
 * Returns the whole seconds on a clock at a moment of the server's time, which is `Date.now()` plus the offset. It is
 * never less than what was counted before, even when a computer's clock is so wrong that the run has not begun yet.
 */
export function liveSeconds(seconds: number, startedAt: string | null, nowMs: number): number {
  const start = parseMoment(startedAt)
  return start ? seconds + Math.max(0, Math.floor((nowMs - start.getTime()) / 1000)) : seconds
}

const SIZES = { row: 't-money-big', figure: 't-figure text-[56px]' }

/**
 * A running clock, as "1:24:07". It reads the time again at every tick and never counts by itself, so it is right at
 * once after a computer slept or a tab was hidden. Only this part is drawn again each second, and not the screen
 * around it.
 */
export function TimerClock({ seconds, startedAt, offsetMs = 0, size = 'row' }: TimerClockProps) {
  const start = parseMoment(startedAt)?.getTime() ?? null
  // A timer set to NaN goes off at once, again and again.
  const offset = Number.isFinite(offsetMs) ? offsetMs : 0

  const subscribe = useCallback(
    (redraw: () => void) => {
      if (start === null) return () => {}
      let timer: ReturnType<typeof setTimeout> | undefined

      /** Draws the clock and waits for its next whole second. A tab that nobody sees waits until it is seen again. */
      function tick() {
        redraw()
        plan()
      }

      /** Sets the one timer. It aims at the clock's own seconds, because a plain interval drifts and then skips one. */
      function plan() {
        clearTimeout(timer)
        if (document.hidden || start === null) return
        const passed = (Date.now() + offset - start) % 1000
        timer = setTimeout(tick, passed < 0 ? -passed : 1000 - passed)
      }

      plan()
      document.addEventListener('visibilitychange', tick)
      return () => {
        clearTimeout(timer)
        document.removeEventListener('visibilitychange', tick)
      }
    },
    [start, offset],
  )

  const shown = useSyncExternalStore(subscribe, () => liveSeconds(seconds, startedAt, Date.now() + offset))
  const text = formatTicking(shown)
  return (
    // The face has no digits of one width, so each digit gets a cell, and the cells are hidden from screen readers, which would read them one by one.
    <span role="timer" aria-live="off" aria-label={text} className={`${SIZES[size]} inline-block whitespace-nowrap`}>
      <FigureCells text={text} cell="w-[0.66em]" />
    </span>
  )
}
