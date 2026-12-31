//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../../test/render'
import { LedgerHero, SEARCH_DELAY, SearchBox } from './LedgerHero'

describe('LedgerHero', () => {
  it('shows what came in, went out and was left, each in its colour', () => {
    renderScreen(<LedgerHero totals={{ income: 5000, expense: -1200.5, profit: 3799.5 }} search="" onSearch={() => {}} choices={0} onOpenFilters={() => {}} />)
    const totals = screen.getByTestId('ledger-totals')
    expect(within(totals).getByText('$5,000.00')).toHaveClass('text-in')
    expect(within(totals).getByText('$1,200.50')).toHaveClass('text-out')
    expect(within(totals).getByText('$3,799.50')).toHaveClass('text-in')
    expect(totals).toHaveTextContent('came in')
    expect(totals).toHaveTextContent('went out')
    expect(totals).toHaveTextContent('profit')
  })

  it('shows a loss below zero and in red', () => {
    renderScreen(<LedgerHero totals={{ income: 10, expense: -100, profit: -90 }} search="" onSearch={() => {}} choices={0} onOpenFilters={() => {}} />)
    expect(screen.getByText('−$90.00')).toHaveClass('text-out')
  })

  it('shows no figures while the totals are not known', () => {
    renderScreen(<LedgerHero totals={undefined} search="" onSearch={() => {}} choices={0} onOpenFilters={() => {}} />)
    expect(screen.getByTestId('ledger-totals')).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument()
  })

  it('opens the filters, and counts the ones in use', async () => {
    const onOpenFilters = vi.fn()
    const { user } = renderScreen(<LedgerHero totals={undefined} search="" onSearch={() => {}} choices={0} onOpenFilters={onOpenFilters} />)
    expect(screen.getByTestId('open-filters')).toHaveTextContent(/^Filter$/)
    await user.click(screen.getByTestId('open-filters'))
    expect(onOpenFilters).toHaveBeenCalledTimes(1)
  })

  it('writes the number of filters on the key', () => {
    renderScreen(<LedgerHero totals={undefined} search="" onSearch={() => {}} choices={3} onOpenFilters={() => {}} />)
    expect(screen.getByTestId('open-filters')).toHaveTextContent('Filter · 3')
  })
})

describe('SearchBox', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  /** Types into the box the way a change event does, without waiting. */
  function type(text: string) {
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: text } })
  }

  it('starts with the search of the address', () => {
    renderScreen(<SearchBox value="depot" onSearch={() => {}} />)
    expect(screen.getByRole('searchbox', { name: 'Search by name' })).toHaveValue('depot')
  })

  it('waits for a pause before it searches, and searches once', () => {
    const onSearch = vi.fn()
    renderScreen(<SearchBox value="" onSearch={onSearch} />)
    type('h')
    act(() => void vi.advanceTimersByTime(SEARCH_DELAY - 50))
    type('ho')
    act(() => void vi.advanceTimersByTime(SEARCH_DELAY - 50))
    type('home')
    expect(onSearch).not.toHaveBeenCalled()
    act(() => void vi.advanceTimersByTime(SEARCH_DELAY))
    expect(onSearch).toHaveBeenCalledTimes(1)
    expect(onSearch).toHaveBeenCalledWith('home')
  })

  it('trims what was typed and does not search for spaces alone', () => {
    const onSearch = vi.fn()
    renderScreen(<SearchBox value="" onSearch={onSearch} />)
    type('   ')
    act(() => void vi.advanceTimersByTime(SEARCH_DELAY * 2))
    expect(onSearch).not.toHaveBeenCalled()
    type('  acme  ')
    act(() => void vi.advanceTimersByTime(SEARCH_DELAY))
    expect(onSearch).toHaveBeenCalledWith('acme')
  })

  it('searches for nothing when the box is cleared', () => {
    const onSearch = vi.fn()
    renderScreen(<SearchBox value="depot" onSearch={onSearch} />)
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    act(() => void vi.advanceTimersByTime(SEARCH_DELAY))
    expect(onSearch).toHaveBeenCalledWith('')
  })

  it('does not search again for what the list already shows', () => {
    const onSearch = vi.fn()
    renderScreen(<SearchBox value="depot" onSearch={onSearch} />)
    type('depot ')
    act(() => void vi.advanceTimersByTime(SEARCH_DELAY * 2))
    expect(onSearch).not.toHaveBeenCalled()
  })
})
