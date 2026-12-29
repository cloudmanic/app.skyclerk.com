//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { HandNote, PenSign } from '../../design/pen'
import { usageWords } from './usage'

interface SnapCounterProps {
  /** How many receipts were sent in this month. */
  used: number
  /** How many a month includes, or null when there is no such number. */
  limit: number | null
}

/**
 * This month's Snap!Clerk usage as a tally: pen strokes, how many are used, and a remark in pen with
 * how many are left.
 */
export function SnapCounter({ used, limit }: SnapCounterProps) {
  const words = usageWords(used, limit)
  return (
    <div data-testid="snap-counter">
      <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-ink">
        <PenSign kind="tally" size={30} />
        <span className="t-slip text-[17px]">
          <strong className="font-extrabold">{words.count}</strong> {words.rest}
        </span>
        {words.note && (
          <HandNote turn={-5} className="ml-1 whitespace-nowrap">
            {words.note}
          </HandNote>
        )}
      </p>
      {words.more && (
        <p className="t-small mt-2 max-w-prose text-ink" data-testid="snap-counter-more">
          {words.more}
        </p>
      )}
    </div>
  )
}
