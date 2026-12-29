//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../../test/render'
import { hasNextKey, ReceiptFacts, ReceiptHead, ReceiptNextKey } from './ReceiptDetail'
import { freezeToday, pendingReceipt, processedReceipt, rejectedReceipt } from './testing'

/** Returns the value drawn beside a label in the list of facts. */
function fact(label: string): HTMLElement {
  const term = within(screen.getByTestId('receipt-facts')).getByText(label, { selector: 'dt' })
  return term.nextElementSibling as HTMLElement
}

describe('ReceiptHead', () => {
  it('says a pending receipt is being read and shows no amount', () => {
    renderScreen(<ReceiptHead receipt={pendingReceipt(1)} />)
    const head = screen.getByTestId('receipt-head')
    expect(within(head).getByRole('heading', { name: 'Being read' })).toBeInTheDocument()
    expect(screen.getByTestId('receipt-status')).toHaveTextContent('Pending')
    expect(within(head).getByText(/We are reading this one/)).toBeInTheDocument()
    expect(head.textContent).not.toMatch(/\$/)
  })

  it('shows who was paid and the amount once a receipt is processed', () => {
    renderScreen(<ReceiptHead receipt={processedReceipt(2)} />)
    const head = screen.getByTestId('receipt-head')
    expect(within(head).getByRole('heading', { name: 'Office Depot' })).toBeInTheDocument()
    expect(screen.getByTestId('receipt-status')).toHaveTextContent('Processed')
    expect(head.textContent).toContain('63.18')
  })

  it('says what to do with a rejected receipt', () => {
    renderScreen(<ReceiptHead receipt={rejectedReceipt(3)} />)
    expect(screen.getByRole('heading', { name: 'Could not be filed' })).toBeInTheDocument()
    expect(screen.getByTestId('receipt-status')).toHaveTextContent('Rejected')
    expect(screen.getByText(/snap it again, or add the expense yourself/i)).toBeInTheDocument()
  })

  it('speaks a size smaller beside the list', () => {
    renderScreen(<ReceiptHead receipt={pendingReceipt(1)} pane />)
    expect(screen.getByRole('heading', { name: 'Being read' })).toHaveClass('t-headline')
  })
})

describe('ReceiptFacts', () => {
  beforeEach(freezeToday)

  it('lists what was read from a processed receipt', () => {
    renderScreen(<ReceiptFacts receipt={processedReceipt(2, { note: 'Printer paper\nfor the office', lat: '45.3', lon: '-122.9' })} />)
    expect(fact('Sent')).toHaveTextContent('Dec 22 at 11:30 AM')
    expect(fact('Processed')).toHaveTextContent('Dec 23 at 9:15 AM')
    expect(fact('Paid to')).toHaveTextContent('Office Depot')
    expect(fact('Category')).toHaveTextContent('Office Supplies')
    expect(within(fact('Labels')).getByText('Travel')).toBeInTheDocument()
    expect(within(fact('Labels')).getByText('Tax Deductible')).toBeInTheDocument()
    expect(fact('Location')).toHaveTextContent('Saved with the receipt')
    expect(screen.getByTestId('receipt-note')).toHaveTextContent('Printer paper for the office')
    expect(screen.queryByTestId('receipt-add-by-hand')).toBeNull()
  })

  it('says the blanks of a pending receipt are not read yet, and shows what the sender typed', () => {
    renderScreen(<ReceiptFacts receipt={pendingReceipt(1, { category: 'Meals', note: 'Lunch with Sam' })} />)
    expect(fact('Paid to')).toHaveTextContent('Not read yet')
    expect(fact('Category')).toHaveTextContent('Meals')
    expect(fact('Labels')).toHaveTextContent('None')
    expect(screen.getByTestId('receipt-note')).toHaveTextContent('Lunch with Sam')
    // The server's "never" date must not show up as a day in the year 1.
    expect(within(screen.getByTestId('receipt-facts')).queryByText('Processed', { selector: 'dt' })).toBeNull()
    expect(within(screen.getByTestId('receipt-facts')).queryByText('Location', { selector: 'dt' })).toBeNull()
    expect(screen.queryByTestId('receipt-note')).not.toBeNull()
  })

  it('leaves the note out when there is none', () => {
    renderScreen(<ReceiptFacts receipt={pendingReceipt(1, { note: '   ' })} />)
    expect(screen.queryByTestId('receipt-note')).toBeNull()
  })

  it('says when a receipt was rejected and offers to add the expense by hand', async () => {
    const addEntry = vi.fn()
    const { user } = renderScreen(<ReceiptFacts receipt={rejectedReceipt(3)} />, { shell: { addEntry } })
    expect(fact('Rejected')).toHaveTextContent('Dec 23 at 9:15 AM')
    expect(fact('Paid to')).toHaveTextContent('None')
    await user.click(screen.getByTestId('receipt-add-by-hand'))
    expect(addEntry).toHaveBeenCalledWith('expense')
  })
})

describe('hasNextKey', () => {
  it('is true only when there is something to do next', () => {
    expect(hasNextKey(pendingReceipt(1))).toBe(false)
    expect(hasNextKey(processedReceipt(2))).toBe(true)
    expect(hasNextKey(processedReceipt(2, { ledger_id: 0 }))).toBe(false)
    expect(hasNextKey(rejectedReceipt(3))).toBe(true)
  })
})

describe('ReceiptNextKey', () => {
  it('leads to the entry a processed receipt became', () => {
    renderScreen(<ReceiptNextKey receipt={processedReceipt(2)} />)
    const key = screen.getByTestId('receipt-open-entry')
    expect(key).toHaveTextContent('View the entry')
    expect(key).toHaveAttribute('href', '/ledger/502')
  })

  it('opens the snap sheet for a rejected receipt', async () => {
    const snapReceipt = vi.fn()
    const { user } = renderScreen(<ReceiptNextKey receipt={rejectedReceipt(3)} />, { shell: { snapReceipt } })
    await user.click(screen.getByTestId('receipt-snap-again'))
    expect(snapReceipt).toHaveBeenCalledOnce()
  })

  it('draws nothing for a pending receipt or a processed one without an entry', () => {
    const { container } = renderScreen(
      <div data-testid="keys">
        <ReceiptNextKey receipt={pendingReceipt(1)} />
        <ReceiptNextKey receipt={processedReceipt(2, { ledger_id: 0 })} />
      </div>,
    )
    expect(screen.getByTestId('keys')).toBeEmptyDOMElement()
    expect(container.querySelector('a')).toBeNull()
  })
})
