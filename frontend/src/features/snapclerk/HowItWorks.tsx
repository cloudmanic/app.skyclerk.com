//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { TextLink } from '../../design/buttons'
import { RowGroup } from '../../design/groups'
import { PenSign } from '../../design/pen'
import { ListRow } from '../../design/rows'
import { stampOf, type ReceiptState } from './status'

/** The three steps from paper to ledger. */
export const STEPS: Array<{ title: string; detail: string }> = [
  { title: 'Snap the receipt', detail: 'A photo or a PDF. Crumpled is fine.' },
  { title: 'We read it', detail: 'Who, when, how much and what for.' },
  { title: 'It lands in your ledger', detail: 'With the receipt attached, ready for tax time.' },
]

/** What each state of a receipt means, in the order a receipt goes through them. */
export const STATE_MEANINGS: Array<{ state: ReceiptState; meaning: string }> = [
  { state: 'pending', meaning: 'We have it and are reading it.' },
  { state: 'processed', meaning: 'Read and filed in your ledger.' },
  { state: 'rejected', meaning: 'We could not read it. Snap it again, or add the expense by hand.' },
]

interface StepsProps {
  /** A heading above the steps. Leave it out where the screen already says what they are. */
  title?: string
}

/**
 * How Snap!Clerk works, as three numbered steps.
 */
export function Steps({ title }: StepsProps) {
  return (
    <RowGroup title={title}>
      {STEPS.map((step, index) => (
        <ListRow
          key={step.title}
          title={step.title}
          subtitle={step.detail}
          leading={
            <span className="t-day min-w-7 text-ink" aria-hidden="true">
              {index + 1}
            </span>
          }
        />
      ))}
    </RowGroup>
  )
}

/**
 * What the pen marks in the list mean, and where to ask when something looks wrong.
 */
export function StatusKey() {
  return (
    <div className="flex flex-col items-start gap-1.5" data-testid="status-key">
      <RowGroup title="What the marks mean">
        {STATE_MEANINGS.map(({ state, meaning }) => {
          const stamp = stampOf(state)
          return (
            <ListRow
              key={state}
              title={stamp.word}
              subtitle={meaning}
              leading={
                <span className="flex min-w-7 justify-start">
                  <PenSign kind={stamp.sign} color={stamp.signColor} size={state === 'rejected' ? 20 : 22} />
                </span>
              }
            />
          )
        })}
      </RowGroup>
      <TextLink to="/support" arrow data-testid="snapclerk-help">
        Something not right? Ask us
      </TextLink>
    </div>
  )
}
