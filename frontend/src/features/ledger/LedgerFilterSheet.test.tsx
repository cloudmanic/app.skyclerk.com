//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { LedgerSummary } from '../../api/types'
import { renderScreen } from '../../test/render'
import { NO_FILTER, type LedgerFilter } from './filters'
import { LedgerFilterSheet } from './LedgerFilterSheet'
import { SUMMARY } from './testing'

interface SheetOptions {
  filter?: LedgerFilter
  /** The filter lists, or null while they have not loaded. */
  data?: LedgerSummary | null
  error?: string | null
}

/** Draws the sheet and returns what it was given to call. */
function renderSheet({ filter = NO_FILTER, data = SUMMARY, error = null }: SheetOptions = {}) {
  const onApply = vi.fn()
  const onClose = vi.fn()
  const retry = vi.fn()
  const view = renderScreen(<LedgerFilterSheet filter={filter} summary={{ data: data ?? undefined, error, retry }} onApply={onApply} onClose={onClose} />)
  return { ...view, onApply, onClose, retry }
}

describe('LedgerFilterSheet', () => {
  it('lists the years, labels and categories with their counts', () => {
    renderSheet()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Show only these.')
    expect(screen.getByRole('radio', { name: '2026, 30 entries' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Travel, 3 entries' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Supplies, 20 entries' })).toBeInTheDocument()
    expect(screen.getByLabelText('From')).toBeInTheDocument()
    expect(screen.getByLabelText('To')).toBeInTheDocument()
  })

  it('says which side of the books the lists are for', () => {
    renderSheet({ filter: { ...NO_FILTER, type: 'income' } })
    expect(screen.getByText('Income only')).toBeInTheDocument()
  })

  it('marks what the filter already has', () => {
    renderSheet({ filter: { ...NO_FILTER, categoryId: 9, labelIds: [7], year: 2025 } })
    expect(screen.getByRole('radio', { name: /^2025/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /^2026/ })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: /^Travel/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /^Supplies/ })).toBeChecked()
  })

  it('applies a category, several labels and a year together, and only when asked', async () => {
    const { user, onApply } = renderSheet({ filter: { ...NO_FILTER, type: 'expense', search: 'depot' } })
    await user.click(screen.getByRole('radio', { name: /^Supplies/ }))
    await user.click(screen.getByRole('checkbox', { name: /^Travel/ }))
    await user.click(screen.getByRole('checkbox', { name: /^Shop/ }))
    await user.click(screen.getByRole('radio', { name: /^2026/ }))
    expect(onApply).not.toHaveBeenCalled()
    await user.click(screen.getByTestId('filter-apply'))
    expect(onApply).toHaveBeenCalledWith({ type: 'expense', search: 'depot', categoryId: 9, labelIds: [4, 7], year: 2026, from: null, to: null })
  })

  it('lets go of a single choice at a second click', async () => {
    const { user, onApply } = renderSheet({ filter: { ...NO_FILTER, categoryId: 9, year: 2026, labelIds: [4] } })
    await user.click(screen.getByRole('radio', { name: /^Supplies/ }))
    await user.click(screen.getByRole('radio', { name: /^2026/ }))
    await user.click(screen.getByRole('checkbox', { name: /^Shop/ }))
    await user.click(screen.getByTestId('filter-apply'))
    expect(onApply).toHaveBeenCalledWith(NO_FILTER)
  })

  it('swaps one category for another, never two', async () => {
    const { user, onApply } = renderSheet({ filter: { ...NO_FILTER, categoryId: 9 } })
    await user.click(screen.getByRole('radio', { name: /^Sales/ }))
    expect(screen.getByRole('radio', { name: /^Supplies/ })).not.toBeChecked()
    await user.click(screen.getByTestId('filter-apply'))
    expect(onApply.mock.calls[0][0].categoryId).toBe(3)
  })

  it('takes a range of days, which lets go of the year', async () => {
    const { user, onApply } = renderSheet({ filter: { ...NO_FILTER, year: 2025 } })
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-01-01' } })
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-03-31' } })
    expect(screen.getByRole('radio', { name: /^2025/ })).not.toBeChecked()
    await user.click(screen.getByTestId('filter-apply'))
    expect(onApply).toHaveBeenCalledWith({ ...NO_FILTER, from: '2026-01-01', to: '2026-03-31' })
  })

  it('lets go of the range when a year is picked, or when asked', async () => {
    const { user, onApply } = renderSheet({ filter: { ...NO_FILTER, from: '2026-01-01', to: '2026-03-31' } })
    await user.click(screen.getByRole('button', { name: 'Any day' }))
    expect(screen.getByLabelText('From')).toHaveValue('')
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-02-01' } })
    await user.click(screen.getByRole('radio', { name: /^2026/ }))
    await user.click(screen.getByTestId('filter-apply'))
    expect(onApply).toHaveBeenCalledWith({ ...NO_FILTER, year: 2026 })
  })

  it('clears every choice but keeps the type and the search', async () => {
    const { user, onApply } = renderSheet({ filter: { type: 'income', search: 'acme', categoryId: 3, labelIds: [4], year: 2026, from: null, to: null } })
    await user.click(screen.getByTestId('filter-clear'))
    expect(screen.getByTestId('filter-clear')).toBeDisabled()
    await user.click(screen.getByTestId('filter-apply'))
    expect(onApply).toHaveBeenCalledWith({ ...NO_FILTER, type: 'income', search: 'acme' })
  })

  it('closes without applying', async () => {
    const { user, onApply, onClose } = renderSheet()
    await user.click(screen.getByRole('radio', { name: /^Supplies/ }))
    await user.click(screen.getByTestId('close'))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onApply).not.toHaveBeenCalled()
  })

  it('shows a wait while the lists load', () => {
    renderSheet({ data: null })
    expect(screen.getByRole('status', { name: 'Loading the filters…' })).toBeInTheDocument()
  })

  it('shows why the lists did not load and tries again', async () => {
    const { user, retry } = renderSheet({ data: null, error: 'We could not reach Skyclerk.' })
    expect(screen.getByRole('alert')).toHaveTextContent('We could not reach Skyclerk.')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('says so when there is nothing to filter by', () => {
    renderSheet({ data: { years: [], labels: [], categories: [] } })
    expect(screen.getByText('Nothing to filter by yet')).toBeInTheDocument()
    expect(screen.queryByLabelText('From')).not.toBeInTheDocument()
  })
})
