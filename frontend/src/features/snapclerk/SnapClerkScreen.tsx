//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { Camera } from 'lucide-react'
import { useState } from 'react'
import { Outlet, useParams } from 'react-router'
import { SNAPCLERK_PAGE_SIZE, useSnapClerkInfinite, useSnapClerkUsage } from '../../api/snapclerk'
import { useShell } from '../../app/shell-context'
import { LoadMore, Pill } from '../../design/buttons'
import { RowGroup } from '../../design/groups'
import { Screen } from '../../design/screen'
import { ErrorState, FormError, LoadingState } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { SNAPCLERK_MONTHLY_LIMIT } from '../../lib/config'
import { StatusKey, Steps } from './HowItWorks'
import { ReceiptPane } from './ReceiptPane'
import { ReceiptRow } from './ReceiptRow'
import { SnapClerkWelcome } from './SnapClerkWelcome'
import { SnapCounter } from './SnapCounter'
import { receiptState } from './status'
import { useMedia, WIDE } from '../../lib/useMedia'

/** How often the list is loaded again while a receipt is still being read. */
export const POLL_MS = 30_000

/**
 * Receipts sent in and what became of them, with this month's usage. On a wide window the chosen receipt
 * stands beside the list; on anything narrower it takes the list's place.
 */
export function SnapClerkScreen() {
  const { id } = useParams()
  const wide = useMedia(WIDE)
  const shell = useShell()
  const [polls, setPolls] = useState(false)
  const list = useSnapClerkInfinite(SNAPCLERK_PAGE_SIZE, { refetchInterval: polls ? POLL_MS : false })
  const usage = useSnapClerkUsage()

  const receipts = list.data?.items ?? []
  // A receipt being read turns into an entry without the user doing anything, so the list keeps looking while one is.
  const hasPending = receipts.some((receipt) => receiptState(receipt.status) === 'pending')
  if (hasPending !== polls) setPolls(hasPending)

  // A narrow window has no room for both, so the open receipt is the whole screen.
  if (id && !wide) return <Outlet />

  const isEmpty = list.isSuccess && receipts.length === 0
  const isSideBySide = wide && receipts.length > 0
  const openId = id ? Number(id) : receipts[0]?.id
  const total = list.data?.total ?? 0

  const snapKey = (
    <Pill variant="main" size={wide ? 'regular' : 'big'} icon={<Camera size={18} strokeWidth={2.6} />} onClick={shell.snapReceipt} data-testid="snapclerk-snap">
      Snap a receipt
    </Pill>
  )

  const hero = (
    <div className="mt-3.5 flex flex-wrap items-center gap-x-6 gap-y-4">
      <div className="min-w-0 flex-1">
        {usage.isError ? (
          <p className="t-small text-ink">We could not load this month’s count.</p>
        ) : (
          usage.data !== undefined && (usage.data > 0 || !isEmpty) && <SnapCounter used={usage.data} limit={SNAPCLERK_MONTHLY_LIMIT} />
        )}
      </div>
      {wide && snapKey}
    </div>
  )

  const listBlock = (
    <>
      <RowGroup title="Sent in" detail={total > receipts.length ? `${receipts.length} of ${total}` : undefined}>
        {receipts.map((receipt) => (
          <ReceiptRow
            key={receipt.id}
            receipt={receipt}
            selected={isSideBySide && receipt.id === openId}
            staysPut={wide}
            onSnapAgain={wide ? undefined : shell.snapReceipt}
          />
        ))}
      </RowGroup>
      {list.isFetchNextPageError && <FormError>{errorMessage(list.error, 'We could not load more receipts. Please try again.')}</FormError>}
      {list.hasNextPage ? (
        <LoadMore busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} />
      ) : (
        <p className="t-small text-ink2">Processed receipts stay attached to their ledger entry.</p>
      )}
      <Steps title="How it works" />
      <StatusKey />
    </>
  )

  return (
    <Screen
      title="Snap!Clerk"
      headline="Snap it. We’ll do the typing."
      tone="sun"
      width={wide ? 'wide' : 'regular'}
      placement={wide ? 'top' : 'side'}
      hero={hero}
      bottom={wide ? undefined : snapKey}
    >
      {list.isPending ? (
        <LoadingState text="Getting your receipts…" />
      ) : list.isError && receipts.length === 0 ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
      ) : isEmpty ? (
        <SnapClerkWelcome />
      ) : isSideBySide ? (
        <div className="grid grid-cols-2 items-start gap-x-10">
          <div className="flex min-w-0 flex-col gap-[26px]">{listBlock}</div>
          <div className="no-scrollbar sticky top-6 max-h-[calc(100dvh-3rem)] min-w-0 overflow-y-auto pb-7 pl-2">
            {id ? <Outlet /> : openId !== undefined && <ReceiptPane receiptId={openId} />}
          </div>
        </div>
      ) : (
        listBlock
      )}
    </Screen>
  )
}
