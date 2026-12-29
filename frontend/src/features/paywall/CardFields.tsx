//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { TextButton } from '../../design/buttons'
import { FieldRow } from '../../design/fields'
import { RuledStack } from '../../design/groups'
import { Spinner } from '../../design/states'
import { cx } from '../../lib/cx'
import { CARD_FIELDS, type CardFieldName, type CardFields as CardFieldsState } from './useCardFields'

const LABELS: Record<CardFieldName, string> = { number: 'Card', expiry: 'Expires', cvc: 'CVC' }

interface CardFieldsProps {
  /** The card form from `useCardFields`. */
  card: CardFieldsState
}

/**
 * The three card boxes as lines of a form, with their waiting and failed states. Stripe draws inside each
 * box, so the boxes stay on the page and stay empty.
 */
export function CardFields({ card }: CardFieldsProps) {
  return (
    <div className="flex flex-col gap-2.5" data-testid="card-fields" data-status={card.status}>
      <RuledStack className={cx(card.status !== 'ready' && 'opacity-55')}>
        {CARD_FIELDS.map((name) => (
          <FieldRow key={name} label={LABELS[name]} problem={card.problems[name]}>
            <div ref={card.mount[name]} className="min-h-6 w-full text-ink" data-testid={`card-${name}`} />
          </FieldRow>
        ))}
      </RuledStack>
      {card.status === 'loading' && (
        <p className="t-small flex items-center gap-2.5 text-ink2">
          <Spinner size={7} label="Loading the card form" />
          <span aria-hidden="true">Loading the card form…</span>
        </p>
      )}
      {card.status === 'failed' && (
        <div role="alert" className="flex flex-col items-start">
          <p className="t-body-strong text-out">{card.problem}</p>
          <TextButton onClick={card.retry} data-testid="card-retry">
            Try again
          </TextButton>
        </div>
      )}
      <p className="t-small text-ink2">We take Visa, Mastercard, American Express and Discover. Your card goes straight to Stripe; Skyclerk never sees or keeps the number.</p>
    </div>
  )
}
