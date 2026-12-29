//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { contactFixture, entryFixture, fileFixture, labelFixture } from '../../api/testing'
import { renderScreen } from '../../test/render'
import { LedgerMonths } from './LedgerMonths'
import { groupByMonth } from './months'

const NOW = new Date(2026, 11, 29)
const ENTRIES = [
  entryFixture({ id: 1, amount: 250, date: new Date(2026, 11, 22, 12).toISOString(), contact: contactFixture({ id: 61, name: 'Acme' }), labels: [], files: [] }),
  entryFixture({ id: 2, amount: -84.12, date: new Date(2026, 11, 14, 12).toISOString(), labels: [labelFixture({ id: 4, name: 'Shop' })], files: [fileFixture(), fileFixture({ id: 121 })] }),
  entryFixture({ id: 3, amount: -10, date: new Date(2026, 10, 30, 12).toISOString(), contact: contactFixture({ id: 62, name: '', first_name: 'Jane', last_name: 'Doe' }), labels: [], files: [] }),
]

describe('LedgerMonths', () => {
  it('draws a heading per month with what the month came to', () => {
    renderScreen(<LedgerMonths months={groupByMonth(ENTRIES, true, NOW)} openId={null} search="" selection={null} onToggle={() => {}} />)
    const headings = screen.getAllByRole('heading', { level: 2 })
    expect(headings.map((heading) => heading.textContent)).toEqual(['December', 'November'])
    const december = headings[0].closest('section') as HTMLElement
    expect(within(december).getByText('+$165.88')).toBeInTheDocument()
    expect(within(december).getByText('2026')).toBeInTheDocument()
  })

  it('leaves the last month without a sum while more rows may follow', () => {
    renderScreen(<LedgerMonths months={groupByMonth(ENTRIES, false, NOW)} openId={null} search="" selection={null} onToggle={() => {}} />)
    const november = screen.getByRole('heading', { name: 'November' }).closest('section') as HTMLElement
    expect(within(november).getAllByText('−$10.00')).toHaveLength(1)
  })

  it('draws each row with its name, category, labels, files and signed amount', () => {
    renderScreen(<LedgerMonths months={groupByMonth(ENTRIES, true, NOW)} openId={null} search="" selection={null} onToggle={() => {}} />)
    const row = screen.getByTestId('entry-2')
    expect(row).toHaveTextContent('Home Depot')
    expect(row).toHaveTextContent('Supplies')
    expect(row).toHaveTextContent('Shop')
    expect(within(row).getByText('−$84.12')).toHaveClass('text-out')
    expect(within(row).getByLabelText('2 attached')).toBeInTheDocument()
    expect(within(screen.getByTestId('entry-1')).getByText('+$250.00')).toHaveClass('text-in')
    expect(screen.getByTestId('entry-3')).toHaveTextContent('Jane Doe')
  })

  it('links each row to its entry and keeps the filters of the address', () => {
    renderScreen(<LedgerMonths months={groupByMonth(ENTRIES, true, NOW)} openId={2} search="?type=expense" selection={null} onToggle={() => {}} />)
    expect(screen.getByTestId('entry-1')).toHaveAttribute('href', '/ledger/1?type=expense')
    expect(screen.getByTestId('entry-2')).toHaveAttribute('aria-current', 'true')
    expect(screen.getByTestId('entry-1')).not.toHaveAttribute('aria-current')
  })

  it('tells the list when a row is about to open', async () => {
    const onOpen = vi.fn()
    const { user, location } = renderScreen(<LedgerMonths months={groupByMonth(ENTRIES, true, NOW)} openId={null} search="" selection={null} onToggle={() => {}} onOpen={onOpen} />)
    await user.click(screen.getByTestId('entry-3'))
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(location()).toBe('/ledger/3')
  })

  it('turns rows into checkboxes while picking, and opens nothing', async () => {
    const onToggle = vi.fn()
    const { user, location } = renderScreen(<LedgerMonths months={groupByMonth(ENTRIES, true, NOW)} openId={null} search="" selection={new Set([2])} onToggle={onToggle} />)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Home Depot, −$84.12' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Acme, +$250.00' })).not.toBeChecked()
    await user.click(screen.getByRole('checkbox', { name: 'Acme, +$250.00' }))
    expect(onToggle).toHaveBeenCalledWith(1)
    expect(location()).toBe('/')
  })
})
