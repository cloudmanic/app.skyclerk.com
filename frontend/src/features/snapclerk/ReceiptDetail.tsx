//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { BookOpen, Camera } from 'lucide-react'
import type { SnapClerk } from '../../api/types'
import { useShell } from '../../app/shell-context'
import { Pill, PillLink, TextButton, type PillSize } from '../../design/buttons'
import { RuledStack, Slip } from '../../design/groups'
import { Figure, flowOf, LabelChip, PenWord } from '../../design/marks'
import { InfoRow } from '../../design/rows'
import { useMoney } from '../../lib/money'
import { cx } from '../../lib/cx'
import { explanationOf, hasEntry, hasPlace, labelNames, receiptMoment, receiptState, receiptTitle, stampOf } from './status'

interface ReceiptHeadProps {
  receipt: SnapClerk
  /** True beside the list on a wide window, where the head stands on paper and speaks a size smaller. */
  pane?: boolean
}

/**
 * Whose receipt it is, how it is doing, the amount once it is known, and what the status means.
 */
export function ReceiptHead({ receipt, pane = false }: ReceiptHeadProps) {
  const money = useMoney()
  const state = receiptState(receipt.status)
  const stamp = stampOf(state)
  return (
    <div className={cx('flex flex-col items-start gap-2.5', !pane && 'mt-2.5')} data-testid="receipt-head">
      <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
        <h2 className={cx(pane ? 't-headline' : 't-title-sm', 'text-ink')}>{receiptTitle(receipt)}</h2>
        <span data-testid="receipt-status">
          <PenWord tone={stamp.tone} lands>
            {stamp.word}
          </PenWord>
        </span>
      </div>
      {receipt.amount !== 0 && <Figure text={money(receipt.amount)} size={pane ? 46 : 62} flow={flowOf(receipt.amount)} className="my-0.5 ml-[0.16em]" />}
      <p className="t-body max-w-prose text-ink2">{explanationOf(state)}</p>
    </div>
  )
}

interface ReceiptFactsProps {
  receipt: SnapClerk
}

/**
 * What is known about a receipt, line by line, and the note that was sent with it. A rejected receipt
 * also offers the way to book the expense without it.
 */
export function ReceiptFacts({ receipt }: ReceiptFactsProps) {
  const shell = useShell()
  const state = receiptState(receipt.status)
  const labels = labelNames(receipt.labels)
  const processed = receiptMoment(receipt.processed_at)
  // A receipt that is still being read has blanks that will fill in, which "None" would deny.
  const blank = state === 'pending' ? 'Not read yet' : 'None'
  return (
    <div className="flex w-full flex-col items-start gap-4" data-testid="receipt-facts">
      <dl className="w-full">
        <RuledStack>
          <InfoRow label="Sent" placeholder="Unknown">
            {receiptMoment(receipt.created_at)}
          </InfoRow>
          {state !== 'pending' && processed && <InfoRow label={state === 'rejected' ? 'Rejected' : 'Processed'}>{processed}</InfoRow>}
          <InfoRow label="Paid to" placeholder={blank}>
            {receipt.contact.trim()}
          </InfoRow>
          <InfoRow label="Category" placeholder={blank}>
            {receipt.category.trim()}
          </InfoRow>
          <InfoRow label="Labels">
            {labels.length > 0 ? (
              <span className="flex flex-wrap gap-x-2 gap-y-1.5">
                {labels.map((label) => (
                  <LabelChip key={label}>{label}</LabelChip>
                ))}
              </span>
            ) : null}
          </InfoRow>
          {hasPlace(receipt) && <InfoRow label="Location">Saved with the receipt</InfoRow>}
        </RuledStack>
      </dl>
      {receipt.note.trim() && (
        <Slip label="Note">
          <p className="t-slip whitespace-pre-line break-words" data-testid="receipt-note">
            {receipt.note.trim()}
          </p>
        </Slip>
      )}
      {state === 'rejected' && (
        <TextButton arrow onClick={() => shell.addEntry('expense')} data-testid="receipt-add-by-hand">
          Add the expense by hand
        </TextButton>
      )}
    </div>
  )
}

/**
 * Says whether there is one thing to do next with a receipt. A pending one only needs patience.
 */
export function hasNextKey(receipt: Pick<SnapClerk, 'status' | 'ledger_id'>): boolean {
  return receiptState(receipt.status) === 'rejected' || hasEntry(receipt)
}

interface ReceiptNextKeyProps {
  receipt: SnapClerk
  size?: PillSize
}

/**
 * The one thing to do next with a receipt: open the entry it became, or send it in again.
 */
export function ReceiptNextKey({ receipt, size = 'big' }: ReceiptNextKeyProps) {
  const shell = useShell()
  if (receiptState(receipt.status) === 'rejected') {
    return (
      <Pill variant="main" size={size} icon={<Camera size={18} strokeWidth={2.6} />} onClick={shell.snapReceipt} data-testid="receipt-snap-again">
        Snap it again
      </Pill>
    )
  }
  if (hasEntry(receipt)) {
    return (
      <PillLink variant="main" size={size} icon={<BookOpen size={18} strokeWidth={2.6} />} to={`/ledger/${receipt.ledger_id}`} data-testid="receipt-open-entry">
        View the entry
      </PillLink>
    )
  }
  return null
}
