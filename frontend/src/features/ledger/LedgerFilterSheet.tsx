//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState, type ReactNode } from 'react'
import type { LedgerSummary } from '../../api/types'
import { Pill, TextButton } from '../../design/buttons'
import { CheckMark, DateField } from '../../design/fields'
import { RowGroup } from '../../design/groups'
import { ListRow, ROW_PRESS } from '../../design/rows'
import { Screen, Sheet } from '../../design/screen'
import { EmptyState, ErrorState, LoadingState } from '../../design/states'
import { choiceCount, clearChoices, toggleLabel, type LedgerFilter } from './filters'

interface ChoiceRowProps {
  name: string
  /** How many entries the choice has. */
  count: number
  on: boolean
  /** Whether several rows of the list can be on at once. */
  many?: boolean
  onClick: () => void
}

/**
 * One choice of a filter list: its name, how many entries it has, and a mark when it is on.
 */
function ChoiceRow({ name, count, on, many, onClick }: ChoiceRowProps) {
  return (
    <button type="button" role={many ? 'checkbox' : 'radio'} aria-checked={on} aria-label={`${name}, ${count} ${count === 1 ? 'entry' : 'entries'}`} className={ROW_PRESS} onClick={onClick}>
      <ListRow
        title={name}
        className="min-h-[50px]"
        trailing={
          <>
            <span className="t-label text-ink2">{count.toLocaleString('en-US')}</span>
            <CheckMark on={on} round={!many} />
          </>
        }
      />
    </button>
  )
}

interface LedgerFilterSheetProps {
  /** The filter in use when the sheet opens. */
  filter: LedgerFilter
  /** The years, labels and categories that have entries, with a count each. */
  summary: { data: LedgerSummary | undefined; error: string | null; retry: () => void }
  /** Runs with the new filter when the user asks to see the entries. */
  onApply: (filter: LedgerFilter) => void
  onClose: () => void
}

/**
 * The sheet that narrows the ledger: one year or a range of days, any of the labels, one category. The
 * choices take effect together when "Show entries" is pressed, so the list behind does not reload at
 * every tick.
 */
export function LedgerFilterSheet({ filter, summary, onApply, onClose }: LedgerFilterSheetProps) {
  const [draft, setDraft] = useState(filter)
  const data = summary.data
  const hasChoices = Boolean(data && (data.years.length > 0 || data.labels.length > 0 || data.categories.length > 0))

  let body: ReactNode
  if (!data && summary.error) body = <ErrorState message={summary.error} onRetry={summary.retry} />
  else if (!data) body = <LoadingState text="Loading the filters…" />
  else if (!hasChoices) body = <EmptyState title="Nothing to filter by yet" message="Years, categories and labels show up here once entries use them." />
  else {
    body = (
      <>
        {data.years.length > 0 && (
          <RowGroup title="Year" detail="Pick one">
            {data.years.map((item) => (
              // A year and a range of days would fight over the same entries, so picking one lets go of the other.
              <ChoiceRow key={item.year} name={String(item.year)} count={item.count} on={draft.year === item.year} onClick={() => setDraft({ ...draft, year: draft.year === item.year ? null : item.year, from: null, to: null })} />
            ))}
          </RowGroup>
        )}
        <RowGroup title="Dates" detail="Or a range of days" trailing={(draft.from || draft.to) && <TextButton onClick={() => setDraft({ ...draft, from: null, to: null })}>Any day</TextButton>}>
          <DateField label="From" value={draft.from ?? ''} max={draft.to ?? undefined} onChange={(day) => setDraft({ ...draft, from: day, year: null })} />
          <DateField label="To" value={draft.to ?? ''} min={draft.from ?? undefined} onChange={(day) => setDraft({ ...draft, to: day, year: null })} />
        </RowGroup>
        {data.labels.length > 0 && (
          <RowGroup title="Labels" detail="Any of these">
            {data.labels.map((label) => (
              <ChoiceRow key={label.id} many name={label.name} count={label.count} on={draft.labelIds.includes(label.id)} onClick={() => setDraft(toggleLabel(draft, label.id))} />
            ))}
          </RowGroup>
        )}
        {data.categories.length > 0 && (
          <RowGroup title="Categories" detail="Pick one">
            {data.categories.map((category) => (
              <ChoiceRow key={category.id} name={category.name} count={category.count} on={draft.categoryId === category.id} onClick={() => setDraft({ ...draft, categoryId: draft.categoryId === category.id ? null : category.id })} />
            ))}
          </RowGroup>
        )}
      </>
    )
  }

  return (
    <Sheet label="Filter" onClose={onClose}>
      <Screen
        title="Filter"
        headline="Show only these."
        trailing={filter.type === 'income' ? 'Income only' : filter.type === 'expense' ? 'Expenses only' : undefined}
        bottom={
          <>
            <Pill size="big" fills={false} disabled={choiceCount(draft) === 0} onClick={() => setDraft(clearChoices(draft))} data-testid="filter-clear">
              Clear
            </Pill>
            <Pill size="big" variant="main" fills={false} className="flex-1" onClick={() => onApply(draft)} data-testid="filter-apply">
              Show entries
            </Pill>
          </>
        }
      >
        {body}
      </Screen>
    </Sheet>
  )
}
