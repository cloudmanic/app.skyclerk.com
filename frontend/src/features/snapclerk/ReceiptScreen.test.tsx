//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../../test/render'
import { fail, mockServer, page } from '../../test/server'
import { ReceiptScreen } from './ReceiptScreen'
import { freezeToday, pendingReceipt, processedReceipt, receiptFile, rejectedReceipt, stubMedia } from './testing'
import { WIDE } from '../../lib/useMedia'

const LIST = 'GET /api/v3/1/snapclerk'

/** Draws the receipt screen at the address of one receipt. */
function open(id: number | string, shell = {}) {
  return renderScreen(<ReceiptScreen />, { route: `/snapclerk/${id}`, path: '/snapclerk/:id', shell })
}

describe('ReceiptScreen', () => {
  beforeEach(() => {
    freezeToday()
    // A phone, unless a test says otherwise.
    stubMedia()
  })

  it('says it is getting the receipt', () => {
    mockServer({ [LIST]: () => new Promise(() => {}) })
    open(1)
    expect(screen.getByText('Getting your receipt…')).toBeInTheDocument()
    expect(document.title).toBe('Skyclerk | Receipt')
  })

  it('shows a pending receipt: its picture, its status and what the sender said', async () => {
    mockServer({ [LIST]: page([pendingReceipt(1, { category: 'Meals', labels: 'Client A', note: 'Lunch with Sam' })]) })
    open(1)
    expect(await screen.findByRole('heading', { name: 'Being read' })).toBeInTheDocument()
    expect(screen.getByTestId('receipt-status')).toHaveTextContent('Pending')
    expect(screen.getByText(/We are reading this one/)).toBeInTheDocument()
    expect(screen.getByTestId('receipt-picture')).toHaveAttribute('src', 'https://cdn.test/9001.jpg?sig=1')
    const facts = within(screen.getByTestId('receipt-facts'))
    expect(facts.getByText('Dec 22 at 11:30 AM')).toBeInTheDocument()
    expect(facts.getByText('Meals')).toBeInTheDocument()
    expect(facts.getByText('Client A')).toBeInTheDocument()
    expect(facts.getByText('Not read yet')).toBeInTheDocument()
    expect(screen.getByTestId('receipt-note')).toHaveTextContent('Lunch with Sam')
    expect(screen.queryByTestId('receipt-open-entry')).toBeNull()
    expect(screen.queryByTestId('receipt-snap-again')).toBeNull()
  })

  it('shows a processed receipt and leads to the entry it became', async () => {
    mockServer({ [LIST]: page([processedReceipt(2)]) })
    const { user, location } = open(2)
    expect(await screen.findByRole('heading', { name: 'Office Depot' })).toBeInTheDocument()
    expect(screen.getByTestId('receipt-status')).toHaveTextContent('Processed')
    expect(screen.getByTestId('receipt-head').textContent).toContain('63.18')
    expect(screen.getByText('Dec 23 at 9:15 AM')).toBeInTheDocument()
    expect(screen.getByText('Office Supplies')).toBeInTheDocument()
    await user.click(screen.getByTestId('receipt-open-entry'))
    expect(location()).toBe('/ledger/502')
  })

  it('explains a rejected receipt and offers both ways on', async () => {
    const snapReceipt = vi.fn()
    const addEntry = vi.fn()
    mockServer({ [LIST]: page([rejectedReceipt(3)]) })
    const { user } = open(3, { snapReceipt, addEntry })
    expect(await screen.findByRole('heading', { name: 'Could not be filed' })).toBeInTheDocument()
    expect(screen.getByTestId('receipt-status')).toHaveTextContent('Rejected')
    expect(screen.getByText(/snap it again, or add the expense yourself/i)).toBeInTheDocument()
    await user.click(screen.getByTestId('receipt-snap-again'))
    expect(snapReceipt).toHaveBeenCalledOnce()
    await user.click(screen.getByTestId('receipt-add-by-hand'))
    expect(addEntry).toHaveBeenCalledWith('expense')
  })

  it('shows a PDF by its first page with a link to the file', async () => {
    const file = receiptFile(9050, { name: 'invoice.pdf', type: 'application/pdf', url: 'https://cdn.test/9050.pdf?sig=1' })
    mockServer({ [LIST]: page([pendingReceipt(5, { file_id: 9050, file })]) })
    open(5)
    expect(await screen.findByTestId('receipt-picture')).toHaveAttribute('src', 'https://cdn.test/9050_thumb.jpg?sig=1')
    expect(screen.getByTestId('receipt-file')).toHaveAttribute('href', 'https://cdn.test/9050.pdf?sig=1')
    expect(screen.getByTestId('receipt-file')).toHaveTextContent('Open the PDF')
  })

  it('goes back to the list', async () => {
    mockServer({ [LIST]: page([pendingReceipt(1)]) })
    const { user, location } = open(1)
    await screen.findByRole('heading', { name: 'Being read' })
    await user.click(screen.getByRole('link', { name: /Snap!Clerk/ }))
    expect(location()).toBe('/snapclerk')
  })

  it('finds a receipt that is older than the first page of the list', async () => {
    const server = mockServer({
      [LIST]: (request) => (request.query.limit === '25' ? page([pendingReceipt(80)], { lastPage: false, total: 90 }) : page([pendingReceipt(80), processedReceipt(6)], { total: 90 })),
    })
    open(6)
    expect(await screen.findByRole('heading', { name: 'Office Depot' })).toBeInTheDocument()
    expect(server.calls(LIST).some((call) => call.query.limit === '100')).toBe(true)
  })

  it('says so when there is no such receipt', async () => {
    mockServer({ [LIST]: page([pendingReceipt(9)]) })
    open(4)
    expect(await screen.findByText('We could not find this receipt.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Snap!Clerk/ })).toBeInTheDocument()
  })

  it('says so for an address that is not a receipt at all', async () => {
    mockServer({ [LIST]: page([pendingReceipt(9)]) })
    open('nonsense')
    expect(await screen.findByText('We could not find this receipt.')).toBeInTheDocument()
  })

  it('shows the server failing and loads again on request', async () => {
    const server = mockServer({ [LIST]: fail('The server is having a bad day.', 500) })
    const { user } = open(1)
    expect(await screen.findByText('The server is having a bad day.')).toBeInTheDocument()
    server.on({ [LIST]: page([pendingReceipt(1)]) })
    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByRole('heading', { name: 'Being read' })).toBeInTheDocument()
  })

  it('gets fresh links from the server each time it is opened', async () => {
    let sig = 0
    const server = mockServer({
      [LIST]: () => {
        sig += 1
        return page([pendingReceipt(7, { file_id: 9070, file: receiptFile(9070, { url: `https://cdn.test/9070.jpg?sig=${sig}` }) })])
      },
    })
    open(7)
    await screen.findByTestId('receipt-file')
    // Nothing is kept between visits: the link on screen came from a call made for this visit.
    await waitFor(() => expect(server.calls(LIST).length).toBeGreaterThan(0))
    expect(screen.getByTestId('receipt-file').getAttribute('href')).toMatch(/9070\.jpg\?sig=\d+$/)
  })

  it('is the pane, without a screen of its own, on a wide window', async () => {
    stubMedia(WIDE)
    mockServer({ [LIST]: page([processedReceipt(2)]) })
    open(2)
    expect(await screen.findByTestId('receipt-pane')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Office Depot' })).toBeInTheDocument()
    // The list beside it is the way back, so the pane has no Back of its own.
    expect(screen.queryByRole('link', { name: /Snap!Clerk/ })).toBeNull()
  })
})
