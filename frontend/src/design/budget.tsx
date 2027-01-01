//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { cx } from '../lib/cx'
import { Swipe } from './pen'

export interface BudgetBarProps {
  /** What is used, in seconds or cents. */
  spent: number
  /** What there is to use, in the same unit. Null is no budget. 0 is a real budget of nothing. */
  budget: number | null
  /** The percent from which the bar turns yellow. */
  warnAt?: number
  /** What is left or over, such as "22:00 left". The caller writes it, because only it knows the unit. */
  text: string
  /** What the bar measures, for screen readers, such as "Budget of Website refresh". */
  label: string
}

/** The shortest swipe, in pixels. Anything shorter is hard to see. */
const SHORTEST = 12

/**
 * Returns the percent to show. It is never rounded to 100 from either side, because 100 says that nothing is left
 * and nothing is over. Used time on a budget of nothing has no percent.
 */
function percentOf(spent: number, budget: number): string {
  if (spent <= 0) return '0%'
  if (budget <= 0) return 'Over'
  const percent = (spent * 100) / budget
  return `${spent > budget ? Math.max(101, Math.round(percent)) : Math.floor(percent)}%`
}

/**
 * How much of a budget is used: a green swipe that turns yellow near the end. Over the budget, the whole width is
 * what was used, with an upright line where the budget ended and red after it. The numbers go under the bar on a
 * phone, and in a column too narrow to leave a bar worth looking at.
 */
export function BudgetBar({ spent, budget, warnAt = 80, text, label }: BudgetBarProps) {
  if (budget === null) {
    return (
      <div className="@container w-full">
        <p className="t-meta text-ink2 md:@min-[300px]:text-right">
          <span className="sr-only">{label}: </span>
          {text}
        </p>
      </div>
    )
  }

  const isOver = spent > budget && spent > 0
  const percent = percentOf(spent, budget)
  const share = isOver ? (budget / spent) * 100 : (spent / budget) * 100
  // Near either end the line moves in a little, so that both parts stay wide enough to see and inside the box.
  const line = `clamp(${SHORTEST}px, ${share.toFixed(2)}%, 100% - ${SHORTEST}px)`
  const isNear = spent * 100 >= warnAt * budget
  const swipe = 'absolute top-0 h-6 text-[24px]'
  return (
    <div className="@container w-full">
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={budget}
        // More than the maximum is not a valid value. The text says how much it really is.
        aria-valuenow={Math.min(Math.max(spent, 0), budget)}
        aria-valuetext={`${percent}, ${text}`}
        className="flex flex-wrap items-center justify-between gap-y-1.5 md:@min-[300px]:flex-nowrap"
      >
        <span aria-hidden="true" className="relative h-[25px] min-w-0 basis-full border-b border-rule2/35 md:@min-[300px]:flex-1 md:@min-[300px]:basis-0">
          {isOver && budget > 0 ? (
            <>
              <Swipe color="var(--leaf)" className={cx(swipe, 'left-0')} style={{ width: line }} />
              <Swipe color="var(--blush)" className={cx(swipe, 'right-0')} style={{ left: line }} />
              <span data-testid="budget-line" className="absolute -top-1.5 -bottom-[5px] w-0.5 -translate-x-1/2 bg-rule2" style={{ left: line }} />
            </>
          ) : isOver ? (
            <Swipe color="var(--blush)" className={cx(swipe, 'inset-x-0')} />
          ) : (
            spent > 0 && <Swipe color={isNear ? 'var(--sun)' : 'var(--leaf)'} className={cx(swipe, 'left-0')} style={{ width: `max(${SHORTEST}px, ${share.toFixed(2)}%)` }} />
          )}
        </span>
        <span className={cx('t-body-strong shrink-0 md:@min-[300px]:min-w-[66px] md:@min-[300px]:pl-3 md:@min-[300px]:text-right', isOver ? 'text-out' : 'text-ink')}>{percent}</span>
        <span className={cx('t-meta shrink-0 text-right md:@min-[300px]:min-w-[142px] md:@min-[300px]:pl-4', isOver ? 'text-out' : 'text-ink2')}>{text}</span>
      </div>
    </div>
  )
}
