//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useMemo, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useRefresh } from '../../api/core'
import { deleteLedgers, useLedgerInfinite, useLedgerPlSummary, useLedgerSummary } from '../../api/ledger'
import type { LedgerEntry } from '../../api/types'
import type { EntryType } from '../../app/shell-context'
import { LoadMore, Pill, TextButton, WordTabs, type Segment } from '../../design/buttons'
import { useOverlay } from '../../design/overlays'
import { Screen } from '../../design/screen'
import { EmptyState, ErrorState, FormError, LoadingState } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { cx } from '../../lib/cx'
import { downloadCsv } from '../../lib/csv'
import { everyEntry, exportFileName, ledgerRows } from './export'
import { FilterChips } from './FilterChips'
import { apiFilters, choiceCount, isFiltered, NO_FILTER, switchType, type FilterEdit, type LedgerFilter } from './filters'
import { FirstEntry } from './FirstEntry'
import { LedgerFilterSheet } from './LedgerFilterSheet'
import { LedgerHero } from './LedgerHero'
import { LedgerMonths } from './LedgerMonths'
import { entryCount, groupByMonth } from './months'
import { entriesPhrase, hasAll, keepListed, selectedIds, toggleAll, toggleRow, type Selection } from './selection'
import { ledgerTotals } from './totals'

const TABS: Array<Segment<'all' | EntryType>> = [
  { value: 'all', label: 'All' },
  { value: 'income', label: 'Income' },
  { value: 'expense', label: 'Expenses' },
]

const NO_ENTRIES: LedgerEntry[] = []

interface LedgerListProps {
  filter: LedgerFilter
  onFilter: (edit: FilterEdit) => void
  /** The entry that is open beside the list, if any. */
  openId: number | null
  /** Runs right before a row opens its entry. */
  onOpen?: () => void
}

/**
 * The ledger's list: the totals of what the filters match, the search and the filters, the entries by
 * month, and a way to pick several entries and delete them together.
 */
export function LedgerList({ filter, onFilter, openId, onOpen }: LedgerListProps) {
  const overlay = useOverlay()
  const refresh = useRefresh()
  const navigate = useNavigate()
  const { search } = useLocation()
  const filters = useMemo(() => apiFilters(filter), [filter])
  const list = useLedgerInfinite(filters, { keepPrevious: true })
  const serverTotals = useLedgerPlSummary(filters, { keepPrevious: true })
  const summary = useLedgerSummary(filter.type ?? 'all')
  const [filtering, setFiltering] = useState(false)
  const [picked, setPicked] = useState<Selection | null>(null)
  const [deleting, setDeleting] = useState(false)

  const entries = list.data?.items ?? NO_ENTRIES
  const complete = list.data !== undefined && !list.hasNextPage
  const count = complete ? entries.length : Math.max(list.data?.total ?? 0, entries.length)
  const months = useMemo(() => groupByMonth(entries, complete), [entries, complete])
  const totals = ledgerTotals({ server: serverTotals.data, entries, complete })
  // A tick only counts while its row is on screen, so a row that left the list cannot be deleted unseen.
  const selection = picked ? keepListed(picked, entries) : null
  const chosen = selection ? selectedIds(selection, entries) : []
  const filtered = isFiltered(filter)
  const isSwitching = list.isPlaceholderData

  if (list.data && !isSwitching && !filtered && entries.length === 0) return <FirstEntry />

  /** Asks first, deletes the ticked entries, and says how it went. Entries that could not be deleted stay ticked. */
  async function deleteChosen() {
    if (deleting || chosen.length === 0) return
    const ids = chosen
    const sure = await overlay.confirm({
      title: ids.length === 1 ? 'Delete 1 entry?' : `Delete ${ids.length} entries?`,
      message: `Are you sure you want to delete ${entriesPhrase(ids.length)}?`,
      confirm: 'Delete',
      danger: true,
    })
    if (!sure) return
    setDeleting(true)
    const result = await overlay.busy('Deleting…', deleteLedgers(ids))
    // The entry open beside the list may be one of those that are gone.
    if (openId !== null && result.deleted.includes(openId)) void navigate({ pathname: '/ledger', search }, { replace: true })
    await refresh()
    setDeleting(false)
    if (result.failed.length === 0) {
      setPicked(null)
      overlay.toast(`${entriesPhrase(result.deleted.length)} deleted.`)
      return
    }
    setPicked(new Set(result.failed.map((item) => item.id)))
    void overlay.message({
      title: result.failed.length === 1 ? '1 entry could not be deleted' : `${result.failed.length} entries could not be deleted`,
      message: `${errorMessage(result.failed[0].error)}\n${result.deleted.length === 0 ? 'Nothing was deleted.' : `${entriesPhrase(result.deleted.length)} deleted.`} What is left is still selected.`,
    })
  }

  /** Saves every entry the filters match as a spreadsheet file, not only the rows loaded so far. */
  async function exportCsv() {
    try {
      const all = await overlay.busy('Getting every entry…', everyEntry(filters))
      downloadCsv(exportFileName(), ledgerRows(all))
      overlay.toast(`${entryCount(all.length)} exported.`)
    } catch (error) {
      void overlay.message({ title: 'The export did not finish', message: errorMessage(error) })
    }
  }

  let body: ReactNode
  if (list.isPending || (isSwitching && entries.length === 0)) body = <LoadingState text="Loading the ledger…" />
  else if (!list.data) body = <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
  else if (entries.length === 0) {
    body = (
      <EmptyState title="Nothing matches" message="No entry fits this search and these filters.">
        <Pill onClick={() => onFilter(() => NO_FILTER)} data-testid="empty-clear">
          Clear filters
        </Pill>
      </EmptyState>
    )
  } else {
    body = (
      <>
        <div className={cx(isSwitching && 'opacity-55 transition-opacity')} aria-busy={isSwitching}>
          <LedgerMonths months={months} openId={openId} search={search} selection={selection} onToggle={(id) => selection && setPicked(toggleRow(selection, id))} onOpen={onOpen} />
        </div>
        <footer className="flex flex-col gap-2">
          {list.isFetchNextPageError && <FormError>{errorMessage(list.error)}</FormError>}
          {list.hasNextPage && <LoadMore busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} />}
          <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4">
            <p className="t-label text-ink2" data-testid="viewing">
              Viewing 1–{entries.length.toLocaleString('en-US')} of {count.toLocaleString('en-US')}
            </p>
            {!selection && (
              <TextButton onClick={() => void exportCsv()} data-testid="export-csv">
                Export as CSV
              </TextButton>
            )}
          </div>
        </footer>
      </>
    )
  }

  return (
    <>
      <Screen
        title="Ledger"
        headline={
          <>
            Every dollar,
            <br />
            line by line.
          </>
        }
        trailing={list.data && !isSwitching ? entryCount(count) : undefined}
        hero={<LedgerHero totals={isSwitching ? undefined : totals} search={filter.search} onSearch={(text) => onFilter((now) => ({ ...now, search: text }))} choices={choiceCount(filter)} onOpenFilters={() => setFiltering(true)} />}
        bottom={
          selection ? (
            <>
              <Pill size="big" fills={false} onClick={() => setPicked(null)} data-testid="select-cancel">
                Cancel
              </Pill>
              <Pill size="big" variant="danger" fills={false} className="flex-1" disabled={chosen.length === 0} busy={deleting} onClick={() => void deleteChosen()} data-testid="select-delete">
                {chosen.length === 0 ? 'Delete' : chosen.length === 1 ? 'Delete 1 entry' : `Delete ${chosen.length} entries`}
              </Pill>
            </>
          ) : undefined
        }
      >
        {selection ? (
          <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4" data-testid="select-bar">
            <div>
              <p className="t-body-strong text-ink" role="status">
                {chosen.length === 0 ? 'Tap the entries to delete' : `${chosen.length} of ${entries.length} selected`}
              </p>
              {list.hasNextPage && <p className="t-meta text-ink2">Load more to pick older ones.</p>}
            </div>
            <TextButton onClick={() => setPicked(toggleAll(selection, entries))} data-testid="select-all">
              {hasAll(selection, entries) ? 'Select none' : 'Select all shown'}
            </TextButton>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-x-4">
            <WordTabs label="Which entries to show" value={filter.type ?? 'all'} segments={TABS} onChange={(type) => onFilter((now) => switchType(now, type === 'all' ? null : type))} />
            {entries.length > 0 && (
              <TextButton onClick={() => setPicked(new Set())} data-testid="select-start">
                Select
              </TextButton>
            )}
          </div>
        )}
        <FilterChips filter={filter} summary={summary.data} count={list.data && !isSwitching ? count : undefined} onFilter={onFilter} />
        {body}
      </Screen>
      {filtering && (
        <LedgerFilterSheet
          filter={filter}
          summary={{ data: summary.data, error: summary.isError ? errorMessage(summary.error) : null, retry: () => void summary.refetch() }}
          onApply={(next) => {
            setFiltering(false)
            onFilter((now) => ({ ...next, type: now.type, search: now.search }))
          }}
          onClose={() => setFiltering(false)}
        />
      )}
    </>
  )
}
