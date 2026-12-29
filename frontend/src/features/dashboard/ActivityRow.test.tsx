//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Activity } from '../../api/types'
import { renderScreen } from '../../test/render'
import { ActivityRow } from './ActivityRow'
import { makeActivity } from './testData'

/** Draws one row of the log on a page of its own. */
function renderRow(activity: Activity, timeOnly?: boolean) {
  return renderScreen(<ActivityRow activity={activity} timeOnly={timeOnly} />)
}

/** A moment on the test computer's own clock, written the way the server writes moments. */
function at(year: number, month: number, day: number, hour = 16, minute = 12): string {
  return new Date(year, month, day, hour, minute).toISOString()
}

describe('ActivityRow', () => {
  beforeEach(() => {
    // Only the clock is held still, so "today" and "yesterday" mean the same on every run.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 29, 15) })
  })

  it('shows who it is about, what was done, by whom and when, with the amount over the kind', () => {
    renderRow(makeActivity({ created_at: at(2026, 11, 23) }))
    const row = screen.getByTestId('activity-4410')
    expect(row).toHaveTextContent('Home Depot')
    expect(row).toHaveTextContent('Added by Jane · Dec 23')
    expect(row).toHaveTextContent('−$84.12')
    expect(row).toHaveTextContent('Expense')
  })

  it('leads to the entry it is about', () => {
    renderRow(makeActivity())
    expect(screen.getByRole('link')).toHaveAttribute('href', '/ledger/912')
  })

  it('reads the whole line out as one sentence', () => {
    renderRow(makeActivity({ created_at: at(2026, 11, 23) }))
    expect(screen.getByRole('link')).toHaveAccessibleName('Expense. Jane added an expense of $84.12 for Home Depot. Dec 23.')
  })

  it('shows income in green with a plus', () => {
    renderRow(makeActivity({ action: 'income', amount: 420, name: 'Acme Design' }))
    const amount = screen.getByText('+$420.00')
    expect(amount).toHaveClass('text-in')
    expect(screen.getByText('Income')).toBeInTheDocument()
  })

  it('strikes the amount of a deleted entry out and leads nowhere', () => {
    renderRow(makeActivity({ sub_action: 'delete', ledger: null }))
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('−$84.12')).toHaveClass('line-through')
    expect(screen.getByTestId('activity-4410')).toHaveTextContent('Deleted by Jane')
  })

  it('does not lead to an entry that has since been deleted', () => {
    renderRow(makeActivity({ ledger: null }))
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('−$84.12')).not.toHaveClass('line-through')
  })

  it('leads a receipt to Snap!Clerk and shows no amount', () => {
    renderRow(makeActivity({ action: 'snapclerk', sub_action: 'create', name: '', amount: 0, ledger: null, ledger_id: 0 }))
    expect(screen.getByRole('link')).toHaveAttribute('href', '/snapclerk')
    const row = screen.getByTestId('activity-4410')
    expect(row).toHaveTextContent('Receipt sent in')
    expect(row).toHaveTextContent('Snap!Clerk')
    expect(row).not.toHaveTextContent('$')
  })

  it('leads a receipt that became an entry to that entry', () => {
    renderRow(makeActivity({ action: 'snapclerk', sub_action: 'update', name: '', amount: 0 }))
    expect(screen.getByRole('link')).toHaveAttribute('href', '/ledger/912')
    expect(screen.getByTestId('activity-4410')).toHaveTextContent('Receipt turned into an entry')
  })

  it('draws a name as plain text, never as markup', () => {
    const { container } = renderRow(makeActivity({ name: '<img src=x onerror=alert(1)><b>Bold</b>' }))
    expect(container.querySelector('img[onerror], img[src="x"]')).toBeNull()
    expect(container.querySelector('b')).toBeNull()
    expect(screen.getByTestId('activity-4410')).toHaveTextContent('<img src=x onerror=alert(1)><b>Bold</b>')
  })

  it('shows the contact’s own picture when the entry still has one', () => {
    const { container } = renderRow(makeActivity())
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://cdn.test/avatars/51.png?sig=1')
  })

  it('never draws the server’s own sentence for an entry', () => {
    renderRow(makeActivity({ message: '<script>alert(1)</script> created an entry' }))
    expect(screen.getByTestId('activity-4410')).not.toHaveTextContent('script')
  })

  it('says the day of an older line, and only the time of one from today', () => {
    const first = renderRow(makeActivity({ created_at: at(2026, 11, 28) }))
    expect(screen.getByTestId('activity-4410')).toHaveTextContent('Added by Jane · Yesterday')
    first.unmount()
    renderRow(makeActivity({ created_at: at(2026, 11, 29, 9, 5) }))
    expect(screen.getByTestId('activity-4410')).toHaveTextContent('Added by Jane · 9:05 AM')
  })

  it('says only the time under a heading that already names the day', () => {
    renderRow(makeActivity({ created_at: at(2026, 11, 23) }), true)
    expect(screen.getByTestId('activity-4410')).toHaveTextContent('Added by Jane · 4:12 PM')
    expect(screen.getByRole('link')).toHaveAccessibleName('Expense. Jane added an expense of $84.12 for Home Depot. 4:12 PM.')
  })

  it('keeps the exact moment on the time for a pointer to read', () => {
    renderRow(makeActivity({ created_at: at(2026, 11, 23) }), true)
    const time = screen.getByText('4:12 PM')
    expect(time).toHaveAttribute('title', 'Dec 23 at 4:12 PM')
    expect(time).toHaveAttribute('datetime', at(2026, 11, 23))
  })

  it('writes money the way the business does', () => {
    renderScreen(<ActivityRow activity={makeActivity()} />, { money: { currency: 'EUR', locale: 'de-DE' } })
    expect(screen.getByTestId('activity-4410')).toHaveTextContent(/84,12\s€/)
  })

  it('shows a line that is not about an entry or a receipt by the server’s words, as plain text', () => {
    renderRow(makeActivity({ action: 'contact', sub_action: 'create', message: 'Jane added <b>a contact</b>.', name: '', amount: 0, ledger: null, ledger_id: 0 }))
    const row = screen.getByTestId('activity-4410')
    expect(row).toHaveTextContent('Jane added <b>a contact</b>.')
    expect(row.querySelector('b')).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
  })
})
