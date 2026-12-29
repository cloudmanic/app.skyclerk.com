//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { ErrorState, LoadingState } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { hasNextKey, ReceiptFacts, ReceiptHead, ReceiptNextKey } from './ReceiptDetail'
import { ReceiptPaper } from './ReceiptPaper'
import { useReceipt } from './useReceipt'

interface ReceiptPaneProps {
  receiptId: number
}

/**
 * One receipt beside the list on a wide window: its state, what to do next, what was read from it, and
 * the receipt itself.
 */
export function ReceiptPane({ receiptId }: ReceiptPaneProps) {
  const { receipt, loadedAt, isLoading, error, reload } = useReceipt(receiptId)
  return (
    <section aria-label="Receipt" className="flex flex-col items-start gap-[18px]" data-testid="receipt-pane">
      {receipt ? (
        <>
          <ReceiptHead receipt={receipt} pane />
          {hasNextKey(receipt) && <ReceiptNextKey receipt={receipt} size="regular" />}
          <ReceiptFacts receipt={receipt} />
          {/* The key starts the picture over for another receipt, so one receipt's failed links do not count against the next. */}
          <ReceiptPaper key={receipt.id} receipt={receipt} loadedAt={loadedAt} reload={reload} />
        </>
      ) : isLoading ? (
        <LoadingState text="Getting your receipt…" />
      ) : (
        <ErrorState message={errorMessage(error, 'We could not find this receipt.')} onRetry={() => void reload().catch(() => {})} />
      )}
    </section>
  )
}
