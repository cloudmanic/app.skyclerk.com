//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../../test/render'
import { ReceiptRow } from './ReceiptRow'
import { freezeToday, pendingReceipt, processedReceipt, receiptFile, rejectedReceipt } from './testing'

describe('ReceiptRow', () => {
  beforeEach(freezeToday)

  it('shows a pending receipt as being read, with when it was snapped', () => {
    renderScreen(<ReceiptRow receipt={pendingReceipt(12, { category: 'Meals', labels: 'Client A', file: receiptFile(201) })} />)
    const row = screen.getByTestId('receipt-12')
    expect(row).toHaveAttribute('href', '/snapclerk/12')
    expect(within(row).getByText('Being read')).toBeInTheDocument()
    expect(within(row).getByText('Snapped Dec 22 · Meals')).toBeInTheDocument()
    expect(within(row).getByText('Client A')).toBeInTheDocument()
    expect(within(row).getByText('Pending')).toHaveClass('text-pen')
    // Nothing is known about the money yet, so no amount is drawn.
    expect(row.textContent).not.toMatch(/\$/)
  })

  it('shows a processed receipt with who was paid, the amount and its labels', () => {
    renderScreen(<ReceiptRow receipt={processedReceipt(13, { file: receiptFile(202) })} />)
    const row = screen.getByTestId('receipt-13')
    expect(within(row).getByText('Office Depot')).toBeInTheDocument()
    expect(within(row).getByText('Dec 22 · Office Supplies')).toBeInTheDocument()
    expect(within(row).getByText('\u2212$63.18')).toHaveClass('text-out')
    expect(within(row).getByText('Travel')).toBeInTheDocument()
    expect(within(row).getByText('Tax Deductible')).toBeInTheDocument()
    expect(within(row).getByText('Processed')).toHaveClass('text-in')
  })

  it('shows a rejected receipt as not filed', () => {
    renderScreen(<ReceiptRow receipt={rejectedReceipt(14, { file: receiptFile(203) })} />)
    const row = screen.getByTestId('receipt-14')
    expect(within(row).getByText('Could not be filed')).toBeInTheDocument()
    expect(within(row).getByText('Rejected')).toHaveClass('text-out')
    expect(screen.queryByTestId('snap-again-14')).toBeNull()
  })

  it('draws a different pen sign for each state', () => {
    const { container } = renderScreen(
      <>
        <ReceiptRow receipt={pendingReceipt(1, { file: receiptFile(204, { thumb_600_by_600_url: '' }) })} />
        <ReceiptRow receipt={processedReceipt(2, { file: receiptFile(205, { thumb_600_by_600_url: '' }) })} />
        <ReceiptRow receipt={rejectedReceipt(3, { file: receiptFile(206, { thumb_600_by_600_url: '' }) })} />
      </>,
    )
    const signs = [1, 2, 3].map((id) => screen.getByTestId(`receipt-${id}`).querySelector('svg'))
    expect(signs.map((sign) => sign?.getAttribute('viewBox'))).toEqual(['0 0 26 28', '0 0 22 18', '0 0 20 20'])
    expect(signs[1]?.getAttribute('stroke')).toBe('var(--money-in)')
    expect(signs[2]?.getAttribute('stroke')).toBe('var(--money-out)')
    expect(container.querySelectorAll('a')).toHaveLength(3)
  })

  it('offers another try on a rejected receipt when asked to', async () => {
    const snapAgain = vi.fn()
    const { user } = renderScreen(<ReceiptRow receipt={rejectedReceipt(15, { file: receiptFile(207) })} onSnapAgain={snapAgain} />)
    await user.click(screen.getByTestId('snap-again-15'))
    expect(snapAgain).toHaveBeenCalledOnce()
    // The link is not inside the row's own link, and the status word is still on the row.
    expect(screen.getByTestId('receipt-15')).not.toContainElement(screen.getByTestId('snap-again-15'))
    expect(within(screen.getByTestId('receipt-15')).getByText('Rejected')).toBeInTheDocument()
  })

  it('does not offer another try on a receipt that is not rejected', () => {
    renderScreen(<ReceiptRow receipt={pendingReceipt(16, { file: receiptFile(208) })} onSnapAgain={() => {}} />)
    expect(screen.queryByTestId('snap-again-16')).toBeNull()
  })

  it('marks the receipt that is open beside the list', () => {
    renderScreen(
      <>
        <ReceiptRow receipt={processedReceipt(17, { file: receiptFile(209) })} selected />
        <ReceiptRow receipt={processedReceipt(18, { file: receiptFile(210) })} />
      </>,
    )
    expect(screen.getByTestId('receipt-17')).toHaveAttribute('aria-current', 'true')
    expect(screen.getByTestId('receipt-18')).not.toHaveAttribute('aria-current')
  })

  it('opens the receipt when the row is clicked', async () => {
    const { user, location } = renderScreen(<ReceiptRow receipt={pendingReceipt(19, { file: receiptFile(211) })} />)
    await user.click(screen.getByTestId('receipt-19'))
    expect(location()).toBe('/snapclerk/19')
  })

  it('names a filed receipt without a contact plainly', () => {
    renderScreen(<ReceiptRow receipt={processedReceipt(20, { contact: '', file: receiptFile(212) })} />)
    expect(within(screen.getByTestId('receipt-20')).getByText('Receipt')).toBeInTheDocument()
  })
})
