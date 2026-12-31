//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { Link } from 'react-router'
import type { SnapClerk } from '../../api/types'
import { TextButton } from '../../design/buttons'
import { LabelChip, MoneyText, PenWord } from '../../design/marks'
import { Marked, PenSign } from '../../design/pen'
import { cx } from '../../lib/cx'
import { ReceiptPicture } from './ReceiptPicture'
import { labelNames, receiptMeta, receiptState, receiptTitle, stampOf } from './status'

interface ReceiptRowProps {
  receipt: SnapClerk
  /** Marks the receipt that is open beside the list on a wide window. */
  selected?: boolean
  /** Keeps the list where it is when the receipt opens beside it and not in its place. */
  staysPut?: boolean
  /** Offers another try on a rejected receipt. Leave it out where the open receipt offers it. */
  onSnapAgain?: () => void
}

/**
 * One receipt in the list: a pen sign for how it is doing, its picture, who and when, the amount once it
 * is known, and the status in pen. The row opens the receipt.
 */
export function ReceiptRow({ receipt, selected = false, staysPut = false, onSnapAgain }: ReceiptRowProps) {
  const state = receiptState(receipt.status)
  const stamp = stampOf(state)
  const labels = labelNames(receipt.labels)
  // A rejected row ends in a link, so its status word moves in under the name to leave the link room.
  const hasLink = state === 'rejected' && Boolean(onSnapAgain)
  const word = <PenWord tone={stamp.tone}>{stamp.word}</PenWord>

  return (
    <div className="flex items-center gap-2">
      <Link
        to={`/snapclerk/${receipt.id}`}
        preventScrollReset={staysPut}
        aria-current={selected ? 'true' : undefined}
        data-testid={`receipt-${receipt.id}`}
        className="-mx-2 block min-w-0 flex-1 px-2 text-left transition-colors hover:bg-rule/60 active:bg-rule"
      >
        <span className="flex min-h-[66px] items-center gap-2.5 py-[9px]">
          <span className="flex w-[22px] shrink-0 justify-center">
            <PenSign kind={stamp.sign} color={stamp.signColor} size={state === 'rejected' ? 20 : 22} />
          </span>
          <ReceiptPicture receipt={receipt} />
          <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
            <span className={cx('t-name line-clamp-2', selected ? 'text-on-sun' : 'text-ink')}>
              <Marked on={selected} outset={5}>
                {receiptTitle(receipt)}
              </Marked>
            </span>
            <span className="t-meta line-clamp-2 text-ink2">{receiptMeta(receipt)}</span>
            {hasLink && word}
            {labels.length > 0 && (
              <span className="flex max-h-[22px] flex-wrap gap-2 overflow-hidden">
                {labels.map((label) => (
                  <LabelChip key={label}>{label}</LabelChip>
                ))}
              </span>
            )}
          </span>
          {!hasLink && (
            <span className="flex shrink-0 flex-col items-end gap-1">
              {receipt.amount !== 0 && <MoneyText amount={receipt.amount} />}
              {word}
            </span>
          )}
        </span>
      </Link>
      {hasLink && (
        <TextButton onClick={onSnapAgain} className="shrink-0 whitespace-nowrap" data-testid={`snap-again-${receipt.id}`}>
          Snap again
        </TextButton>
      )}
    </div>
  )
}
