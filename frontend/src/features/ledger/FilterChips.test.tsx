//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../../test/render'
import { FilterChips, filterChips } from './FilterChips'
import { NO_FILTER, type FilterEdit, type LedgerFilter } from './filters'
import { SUMMARY } from './testing'

const FULL: LedgerFilter = { type: 'expense', search: ' depot ', categoryId: 9, labelIds: [4, 7], year: 2026, from: null, to: null }

/** Runs the change a click asked for on a filter, to see what it leaves. */
function applied(onFilter: ReturnType<typeof vi.fn>, to: LedgerFilter): LedgerFilter {
  const edit = onFilter.mock.calls.at(-1)?.[0] as FilterEdit
  return edit(to)
}

describe('filterChips', () => {
  it('lists nothing for an open ledger, and nothing for the type alone', () => {
    expect(filterChips(NO_FILTER, SUMMARY)).toEqual([])
    expect(filterChips({ ...NO_FILTER, type: 'income' }, SUMMARY)).toEqual([])
  })

  it('names every filter in use', () => {
    expect(filterChips(FULL, SUMMARY).map((chip) => chip.text)).toEqual(['“depot”', 'Supplies', 'Shop', 'Travel', '2026'])
  })

  it('writes a range of days in words', () => {
    expect(filterChips({ ...NO_FILTER, from: '2026-01-01', to: '2026-03-31' }, SUMMARY).map((chip) => chip.text)).toEqual(['Jan 1 – Mar 31, 2026'])
  })

  it('still shows a category and a label whose names are not known', () => {
    expect(filterChips({ ...NO_FILTER, categoryId: 99, labelIds: [98] }, undefined).map((chip) => chip.text)).toEqual(['Category', 'Label'])
  })

  it('takes off only its own filter', () => {
    const chips = filterChips(FULL, SUMMARY)
    const after = (key: string) => chips.find((chip) => chip.key === key)?.remove(FULL)
    expect(after('search')).toEqual({ ...FULL, search: '' })
    expect(after('category')).toEqual({ ...FULL, categoryId: null })
    expect(after('label-4')).toEqual({ ...FULL, labelIds: [7] })
    expect(after('year')).toEqual({ ...FULL, year: null })
  })
})

describe('FilterChips', () => {
  it('draws nothing when nothing is narrowed', () => {
    renderScreen(<FilterChips filter={NO_FILTER} summary={SUMMARY} count={38} onFilter={() => {}} />)
    expect(screen.queryByTestId('filter-chips')).not.toBeInTheDocument()
  })

  it('says how many entries match', () => {
    renderScreen(<FilterChips filter={FULL} summary={SUMMARY} count={1} onFilter={() => {}} />)
    expect(screen.getByText('Showing 1 entry')).toBeInTheDocument()
  })

  it('does not guess a count that is not known yet', () => {
    renderScreen(<FilterChips filter={FULL} summary={SUMMARY} count={undefined} onFilter={() => {}} />)
    expect(screen.getByText('Filtered')).toBeInTheDocument()
  })

  it('removes one filter at a click', async () => {
    const onFilter = vi.fn()
    const { user } = renderScreen(<FilterChips filter={FULL} summary={SUMMARY} count={3} onFilter={onFilter} />)
    await user.click(screen.getByRole('button', { name: 'Remove filter Travel' }))
    expect(applied(onFilter, FULL)).toEqual({ ...FULL, labelIds: [4] })
    await user.click(screen.getByRole('button', { name: 'Remove filter “depot”' }))
    expect(applied(onFilter, FULL)).toEqual({ ...FULL, search: '' })
  })

  it('clears every chip at once and keeps the type', async () => {
    const onFilter = vi.fn()
    const { user } = renderScreen(<FilterChips filter={FULL} summary={SUMMARY} count={3} onFilter={onFilter} />)
    await user.click(screen.getByTestId('clear-filters'))
    expect(applied(onFilter, FULL)).toEqual({ ...NO_FILTER, type: 'expense' })
  })
})
