//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { PenSign } from '../../design/pen'
import { cx } from '../../lib/cx'

/** The reasons to sign up, each a claim and what stands behind it. */
export const REASONS: Array<{ claim: string; proof: string }> = [
  { claim: 'Millions managed every day.', proof: 'Our users trust us with their transactions.' },
  { claim: 'Great customer service.', proof: 'We’re always here to help.' },
  { claim: 'Always secure. Always reliable.', proof: 'Your data gets backed up every day.' },
]

interface WhySkyclerkProps {
  className?: string
}

/**
 * A few good reasons to sign up, ticked off beside the form. It takes the colours of the surface it stands on.
 */
export function WhySkyclerk({ className }: WhySkyclerkProps) {
  return (
    <section className={cx('flex-col gap-3', className)} aria-label="Why Skyclerk?" data-testid="why-skyclerk">
      <div>
        <h2 className="t-card-title text-ink">Why Skyclerk?</h2>
        <p className="t-label mt-1 text-ink2">We have a few good reasons:</p>
      </div>
      <ul className="border-t-[1.5px] border-rule2">
        {REASONS.map((reason) => (
          <li key={reason.claim} className="flex items-start gap-3 border-b border-rule py-3">
            <PenSign kind="tick" color="var(--money-in)" size={20} className="mt-0.5" />
            <div className="min-w-0">
              <p className="t-mini text-ink">{reason.claim}</p>
              <p className="t-small mt-0.5 text-ink2">{reason.proof}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
