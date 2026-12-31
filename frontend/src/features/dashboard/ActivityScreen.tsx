//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { ACTIVITY_PAGE_SIZE, useActivitiesInfinite } from '../../api/activities'
import { useShell } from '../../app/shell-context'
import { LoadMore, Pill } from '../../design/buttons'
import { RowGroup } from '../../design/groups'
import { Screen } from '../../design/screen'
import { EmptyState, ErrorState, FormError, LoadingState } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { isToday } from '../../lib/dates'
import { ActivityRow } from './ActivityRow'
import { dayDetail, dayTitle, groupByDay, viewingText } from './activityText'

/**
 * Who changed what in this business: the whole log, newest first, under a heading per day, a page at a time.
 */
export function ActivityScreen() {
  const shell = useShell()
  const query = useActivitiesInfinite({ limit: ACTIVITY_PAGE_SIZE })
  const list = query.data
  const viewing = list ? viewingText(list.items.length, list.total) : null

  return (
    <Screen title="Activity" headline="What happened." back="/" trailing={viewing ? <span className="hidden md:inline">{viewing}</span> : undefined}>
      {list ? (
        list.items.length === 0 ? (
          <div data-testid="activity-empty">
            <EmptyState title="Nothing has happened yet" message="Every entry added, changed or deleted and every receipt sent in is written down here.">
              <Pill onClick={shell.openAddChooser}>Add an entry</Pill>
            </EmptyState>
          </div>
        ) : (
          <>
            {groupByDay(list.items).map((day) => (
              <RowGroup key={day.day.getTime()} title={dayTitle(day.day)} detail={dayDetail(day.day)} current={isToday(day.day)}>
                {day.items.map((activity) => (
                  <ActivityRow key={activity.id} activity={activity} timeOnly />
                ))}
              </RowGroup>
            ))}
            <div className="flex flex-col items-center gap-3">
              {viewing && (
                <p className="t-label text-ink2" data-testid="activity-range">
                  {viewing}
                </p>
              )}
              {/* The lines already on screen stay when the next page fails, so the reason is said here. */}
              {query.isFetchNextPageError && <FormError>{errorMessage(query.error, 'We could not load more. Please try again.')}</FormError>}
              {query.hasNextPage && <LoadMore busy={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()} />}
            </div>
          </>
        )
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <LoadingState text="Reading the log…" />
      )}
    </Screen>
  )
}
