//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { plural } from '../../lib/text'

/** The words of the usage tally. */
export interface UsageWords {
  /** The part drawn heavy, such as "3 of 100". */
  count: string
  /** What follows it, such as "used this month." */
  rest: string
  /** The remark in pen, such as "97 to go". Empty when there is nothing to remark. */
  note: string
  /** A full sentence for when the month's receipts are used up, or null. */
  more: string | null
}

/**
 * Cleans a count from the server: a whole number, never below zero.
 */
export function wholeCount(value: number | null | undefined): number {
  const count = Math.floor(Number(value))
  return Number.isFinite(count) && count > 0 ? count : 0
}

/**
 * Writes how many receipts were sent this month against what a plan includes. The server counts by
 * calendar month and keeps taking receipts past the number, so going over is said plainly and not as an error.
 * Pass no limit for a plan without one.
 */
export function usageWords(used: number | null | undefined, limit: number | null): UsageWords {
  const sent = wholeCount(used)
  const rest = 'used this month.'
  if (limit === null || limit <= 0) return { count: plural(sent, 'snap'), rest, note: '', more: null }

  const count = `${sent.toLocaleString('en-US')} of ${limit.toLocaleString('en-US')}`
  if (sent < limit) return { count, rest, note: `${(limit - sent).toLocaleString('en-US')} to go`, more: null }
  if (sent === limit) return { count, rest, note: 'all used', more: `That is all ${limit.toLocaleString('en-US')} for this month. The count starts again on the 1st.` }
  const over = (sent - limit).toLocaleString('en-US')
  return { count, rest, note: `${over} over`, more: `That is ${over} more than the ${limit.toLocaleString('en-US')} a month includes. The count starts again on the 1st.` }
}
