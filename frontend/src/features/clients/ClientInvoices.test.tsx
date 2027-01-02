//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { fail, mockServer, page } from '../../test/server'
import { at } from '../more/testData'
import { ClientInvoices, invoiceLine, type ClientInvoice } from './ClientInvoices'

const INVOICES = `GET ${at('/invoices')}`
const TODAY = '2026-12-10'

/** An invoice that was sent and is due in twenty days. */
const OPEN: ClientInvoice = {
  id: 43,
  number: 'HS-0043',
  subject: 'Website, November',
  state: 'open',
  display_status: 'viewed',
  is_late: false,
  days_late: 0,
  issue_date: '2026-11-30',
  due_date: '2026-12-30',
  currency: 'USD',
  total_cents: 389011,
  paid_cents: 0,
  due_cents: 389011,
  paid_on: null,
  closed_at: null,
}

/** Writes an amount in the simplest way. */
const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`

describe('invoiceLine', () => {
  it.each<[string, Partial<ClientInvoice>, string]>([
    ['a draft', { state: 'draft' }, 'not sent yet'],
    ['an open one', {}, 'due in 20 days'],
    ['one that is due tomorrow', { due_date: '2026-12-11' }, 'due tomorrow'],
    ['one that is due today', { due_date: TODAY }, 'due today'],
    ['a late one', { is_late: true, days_late: 1, due_date: '2026-12-09' }, '1 day late'],
    ['one that is paid in part', { paid_cents: 100000, due_cents: 289011 }, '$2890.11 left · due in 20 days'],
    ['one without a due date', { due_date: null }, ''],
    ['a paid one without a day', { state: 'paid' }, 'paid'],
    ['one that was written off without a day', { state: 'closed' }, 'written off'],
  ])('says where %s stands', (_what, over, line) => {
    expect(invoiceLine({ ...OPEN, ...over }, dollars, TODAY)).toBe(line)
  })

  it('says when one was paid or written off', () => {
    expect(invoiceLine({ ...OPEN, state: 'paid', paid_on: '2020-12-02' }, dollars, TODAY)).toBe('paid Dec 2, 2020')
    expect(invoiceLine({ ...OPEN, state: 'closed', closed_at: '2020-12-03T12:00:00Z' }, dollars, TODAY)).toBe('written off Dec 3, 2020')
  })
})

describe('ClientInvoices', () => {
  it('links to the newest invoices, each in its own money, and to all of them', async () => {
    const server = mockServer({ [INVOICES]: page([OPEN, { ...OPEN, id: 40, number: 'HS-0040', subject: '', state: 'draft', display_status: 'draft', currency: 'EUR', total_cents: 240000 }]) })
    renderScreen(<ClientInvoices clientId={12} />)
    const first = await screen.findByRole('link', { name: /HS-0043/ })
    expect(first).toHaveAttribute('href', '/invoices/43')
    expect(first).toHaveTextContent('Website, November')
    expect(first).toHaveTextContent('Viewed')
    expect(first).toHaveTextContent('$3,890.11')
    const second = screen.getByRole('link', { name: /HS-0040/ })
    expect(second).toHaveTextContent('€2,400.00')
    expect(second).toHaveTextContent('not sent yet')
    expect(screen.getByRole('link', { name: 'See all' })).toHaveAttribute('href', '/invoices?tab=all&client=12')
    expect(server.requests[0].query).toEqual({ client_id: '12', limit: '10' })
  })

  it('marks what is late', async () => {
    mockServer({ [INVOICES]: page([{ ...OPEN, is_late: true, days_late: 4, display_status: 'late' }]) })
    renderScreen(<ClientInvoices clientId={12} />)
    expect(await screen.findByText('4 days late')).toHaveClass('text-out')
  })

  it('says so when there is none, and then has nothing to see', async () => {
    mockServer({ [INVOICES]: page([]) })
    renderScreen(<ClientInvoices clientId={12} />)
    expect(await screen.findByText('No invoices yet')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'See all' })).toBeNull()
  })

  it('shows one line when they did not load, and tries again', async () => {
    const server = mockServer({ [INVOICES]: fail('Busy.', 500) })
    const { user } = renderScreen(<ClientInvoices clientId={12} />)
    expect(await screen.findByText('These did not load.')).toBeInTheDocument()
    server.on({ [INVOICES]: page([OPEN]) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('link', { name: /HS-0043/ })).toBeInTheDocument()
  })
})
