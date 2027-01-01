//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useParams } from 'react-router'
import { Columns } from '../../design/groups'
import { Screen } from '../../design/screen'
import { ErrorState, LoadingState } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { hasNextKey, ReceiptFacts, ReceiptHead, ReceiptNextKey } from './ReceiptDetail'
import { ReceiptPane } from './ReceiptPane'
import { ReceiptPaper } from './ReceiptPaper'
import { useMedia, WIDE } from '../../lib/useMedia'
import { useReceipt } from './useReceipt'

/**
 * One Snap!Clerk receipt: the picture or PDF, its status and what was read from it. On a wide window it
 * is the pane beside the list; on anything narrower it is a screen of its own.
 */
export function ReceiptScreen() {
  const { id } = useParams()
  const receiptId = Number(id)
  const wide = useMedia(WIDE)
  return wide ? <ReceiptPane receiptId={receiptId} /> : <ReceiptPage receiptId={receiptId} />
}

/**
 * The receipt as a screen of its own, with Back to the list.
 */
function ReceiptPage({ receiptId }: { receiptId: number }) {
  const { receipt, loadedAt, isLoading, error, reload } = useReceipt(receiptId)
  return (
    <Screen
      title="Receipt"
      width="wide"
      back="/snapclerk"
      backLabel="Snap!Clerk"
      hidesHeadline={Boolean(receipt)}
      hero={receipt && <ReceiptHead receipt={receipt} />}
      bottom={receipt && hasNextKey(receipt) ? <ReceiptNextKey receipt={receipt} /> : undefined}
    >
      {receipt ? (
        <Columns>
          <ReceiptPaper key={receipt.id} receipt={receipt} loadedAt={loadedAt} reload={reload} />
          <ReceiptFacts receipt={receipt} />
        </Columns>
      ) : isLoading ? (
        <LoadingState text="Getting your receipt…" />
      ) : (
        <ErrorState message={errorMessage(error, 'We could not find this receipt.')} onRetry={() => void reload().catch(() => {})} />
      )}
    </Screen>
  )
}
