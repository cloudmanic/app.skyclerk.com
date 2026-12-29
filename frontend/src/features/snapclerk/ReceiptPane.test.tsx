//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../../test/render'
import { fail, mockServer, page } from '../../test/server'
import { ReceiptPane } from './ReceiptPane'
import { freezeToday, pendingReceipt, processedReceipt, rejectedReceipt } from './testing'

const LIST = 'GET /api/v3/1/snapclerk'

/** Shows one receipt and then the next, as picking another row of the list does. */
function Switching() {
  const [id, setId] = useState(1)
  return (
    <>
      <ReceiptPane receiptId={id} />
      <button onClick={() => setId(2)}>Next receipt</button>
    </>
  )
}

describe('ReceiptPane', () => {
  beforeEach(freezeToday)

  it('says it is getting the receipt', () => {
    mockServer({ [LIST]: () => new Promise(() => {}) })
    renderScreen(<ReceiptPane receiptId={1} />)
    expect(within(screen.getByTestId('receipt-pane')).getByText('Getting your receipt…')).toBeInTheDocument()
  })

  it('shows a pending receipt with nothing to do but wait', async () => {
    mockServer({ [LIST]: page([pendingReceipt(1, { note: 'Lunch with Sam' })]) })
    renderScreen(<ReceiptPane receiptId={1} />)
    const pane = within(await screen.findByRole('region', { name: 'Receipt' }))
    expect(await pane.findByRole('heading', { name: 'Being read' })).toBeInTheDocument()
    expect(pane.getByTestId('receipt-status')).toHaveTextContent('Pending')
    expect(pane.getByTestId('receipt-note')).toHaveTextContent('Lunch with Sam')
    expect(pane.getByTestId('receipt-picture')).toHaveAttribute('src', 'https://cdn.test/9001.jpg?sig=1')
    expect(pane.queryByTestId('receipt-open-entry')).toBeNull()
    expect(pane.queryByTestId('receipt-snap-again')).toBeNull()
  })

  it('shows a processed receipt with the way to its entry', async () => {
    mockServer({ [LIST]: page([processedReceipt(2)]) })
    renderScreen(<ReceiptPane receiptId={2} />)
    expect(await screen.findByRole('heading', { name: 'Office Depot' })).toBeInTheDocument()
    expect(screen.getByTestId('receipt-status')).toHaveTextContent('Processed')
    expect(screen.getByTestId('receipt-head').textContent).toContain('63.18')
    expect(screen.getByTestId('receipt-open-entry')).toHaveAttribute('href', '/ledger/502')
    expect(screen.getByText('Dec 23 at 9:15 AM')).toBeInTheDocument()
  })

  it('shows a rejected receipt with what to do next', async () => {
    const snapReceipt = vi.fn()
    mockServer({ [LIST]: page([rejectedReceipt(3)]) })
    const { user } = renderScreen(<ReceiptPane receiptId={3} />, { shell: { snapReceipt } })
    expect(await screen.findByRole('heading', { name: 'Could not be filed' })).toBeInTheDocument()
    expect(screen.getByTestId('receipt-status')).toHaveTextContent('Rejected')
    expect(screen.getByTestId('receipt-add-by-hand')).toBeInTheDocument()
    await user.click(screen.getByTestId('receipt-snap-again'))
    expect(snapReceipt).toHaveBeenCalledOnce()
  })

  it('says so when the receipt is not there', async () => {
    mockServer({ [LIST]: page([pendingReceipt(9)]) })
    renderScreen(<ReceiptPane receiptId={4} />)
    expect(await screen.findByText('We could not find this receipt.')).toBeInTheDocument()
  })

  it('shows the server failing and loads again on request', async () => {
    const server = mockServer({ [LIST]: fail('The server is having a bad day.', 500) })
    const { user } = renderScreen(<ReceiptPane receiptId={1} />)
    expect(await screen.findByText('The server is having a bad day.')).toBeInTheDocument()
    server.on({ [LIST]: page([pendingReceipt(1)]) })
    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByRole('heading', { name: 'Being read' })).toBeInTheDocument()
  })

  it('starts the picture over when another receipt is opened', async () => {
    mockServer({ [LIST]: page([pendingReceipt(2), pendingReceipt(1)]) })
    const { user } = renderScreen(<Switching />)
    fireEvent.error(await screen.findByTestId('receipt-picture'))
    expect(await screen.findByText('We could not load the picture of this receipt.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next receipt' }))
    // One receipt's broken picture says nothing about the next one's.
    expect(await screen.findByTestId('receipt-picture')).toHaveAttribute('src', 'https://cdn.test/9002.jpg?sig=1')
  })
})
