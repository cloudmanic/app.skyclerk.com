//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useActivities } from '../../api/activities'
import { RowGroup } from '../../design/groups'
import { ErrorState } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { ActivityRow } from '../dashboard/ActivityRow'

/** How many lines of history are asked for. An entry rarely has more than a handful. */
const HISTORY_LIMIT = 100

interface EntryHistoryProps {
  ledgerId: number
}

/**
 * What happened to an entry: who added it and who changed it, latest first.
 */
export function EntryHistory({ ledgerId }: EntryHistoryProps) {
  const history = useActivities({ ledgerId, limit: HISTORY_LIMIT })
  const items = history.data?.items ?? []
  return (
    <section data-testid="entry-history">
      <RowGroup title="History">
        {history.isPending ? (
          <p className="t-label flex min-h-[54px] items-center text-ink2">Loading…</p>
        ) : !history.data ? (
          <div className="py-3">
            <ErrorState message={errorMessage(history.error)} onRetry={() => void history.refetch()} />
          </div>
        ) : items.length === 0 ? (
          <p className="t-label flex min-h-[54px] items-center text-ink2">Nothing recorded for this entry.</p>
        ) : (
          items.map((activity) => <ActivityRow key={activity.id} activity={activity} />)
        )}
      </RowGroup>
    </section>
  )
}
