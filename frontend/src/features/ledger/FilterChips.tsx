//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { X } from 'lucide-react'
import { TextButton } from '../../design/buttons'
import type { LedgerSummary } from '../../api/types'
import { clearChoices, rangeText, type FilterEdit, type LedgerFilter } from './filters'
import { entryCount } from './months'

/** One filter in use, with the words it shows and how to take it off. */
export interface FilterChip {
  key: string
  text: string
  remove: FilterEdit
}

/**
 * Lists the filters in use, in the order they are drawn. The type is left out, because the tabs show it.
 * A category or label the lists do not know yet is still shown, so it can always be taken off.
 */
export function filterChips(filter: LedgerFilter, summary: LedgerSummary | undefined): FilterChip[] {
  const chips: FilterChip[] = []
  if (filter.search.trim()) chips.push({ key: 'search', text: `“${filter.search.trim()}”`, remove: (now) => ({ ...now, search: '' }) })
  if (filter.categoryId !== null) {
    const name = summary?.categories.find((category) => category.id === filter.categoryId)?.name
    chips.push({ key: 'category', text: name ?? 'Category', remove: (now) => ({ ...now, categoryId: null }) })
  }
  for (const id of filter.labelIds) {
    const name = summary?.labels.find((label) => label.id === id)?.name
    chips.push({ key: `label-${id}`, text: name ?? 'Label', remove: (now) => ({ ...now, labelIds: now.labelIds.filter((other) => other !== id) }) })
  }
  if (filter.year !== null) chips.push({ key: 'year', text: String(filter.year), remove: (now) => ({ ...now, year: null }) })
  const range = rangeText(filter)
  if (range) chips.push({ key: 'range', text: range, remove: (now) => ({ ...now, from: null, to: null }) })
  return chips
}

interface FilterChipsProps {
  filter: LedgerFilter
  /** The names of the categories and labels, once loaded. */
  summary: LedgerSummary | undefined
  /** How many entries the filters match, or nothing while that is not known. */
  count: number | undefined
  onFilter: (edit: FilterEdit) => void
}

/**
 * The filters in use, each with a way to take it off, so a narrowed ledger never looks like the whole one.
 * Nothing is drawn when the ledger is not narrowed by a search or a choice of the filter sheet.
 */
export function FilterChips({ filter, summary, count, onFilter }: FilterChipsProps) {
  const chips = filterChips(filter, summary)
  if (chips.length === 0) return null
  return (
    <section aria-label="Filters in use" className="flex flex-col" data-testid="filter-chips">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <p className="t-label text-ink2">{count === undefined ? 'Filtered' : `Showing ${entryCount(count)}`}</p>
        <TextButton onClick={() => onFilter((now) => ({ ...clearChoices(now), search: '' }))} data-testid="clear-filters">
          Clear all
        </TextButton>
      </div>
      <ul className="-my-1 flex flex-wrap gap-x-2">
        {chips.map((chip) => (
          <li key={chip.key} className="min-w-0">
            <button type="button" aria-label={`Remove filter ${chip.text}`} onClick={() => onFilter(chip.remove)} className="flex min-h-11 max-w-full items-center hover:opacity-75 active:opacity-55">
              <span className="t-small-strong flex min-w-0 items-center gap-1.5 rounded-full border-[1.5px] border-ink py-[5px] pr-2.5 pl-3 text-ink">
                <span className="truncate">{chip.text}</span>
                <X size={14} strokeWidth={2.8} className="shrink-0" aria-hidden="true" />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
