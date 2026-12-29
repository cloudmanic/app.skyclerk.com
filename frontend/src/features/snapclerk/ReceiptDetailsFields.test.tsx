//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { fail, failFields, json, mockServer, page } from '../../test/server'
import { NO_DETAILS, ReceiptDetailsFields, type ReceiptDetails } from './ReceiptDetailsFields'

const CATEGORIES = 'GET /api/v3/1/categories'
const LABELS = 'GET /api/v3/1/labels'

/** The expense categories and labels of the test business, as the server sends them. */
const ROUTES = {
  [CATEGORIES]: page([
    { id: 1, account_id: 1, name: 'Meals', type: '1', count: 4 },
    { id: 2, account_id: 1, name: 'Office Supplies', type: '1', count: 2 },
  ]),
  [LABELS]: page([
    { id: 4, account_id: 1, name: 'Client A', count: 1 },
    { id: 5, account_id: 1, name: 'Tax Deductible', count: 3 },
  ]),
}

/** Holds the details the way the sheet does and shows them, so a test can read what was set. */
function Harness({ start = NO_DETAILS }: { start?: ReceiptDetails }) {
  const [value, setValue] = useState(start)
  return (
    <>
      <ReceiptDetailsFields value={value} onChange={setValue} />
      <output data-testid="value">{JSON.stringify(value)}</output>
    </>
  )
}

/** Reads the details the harness holds now. */
function held(): ReceiptDetails {
  return JSON.parse(screen.getByTestId('value').textContent ?? '{}') as ReceiptDetails
}

describe('ReceiptDetailsFields', () => {
  it('starts with nothing filled in, and says who fills each blank', () => {
    mockServer(ROUTES)
    renderScreen(<Harness />)
    expect(screen.getByRole('button', { name: 'Category: Let us pick one' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Labels: None' })).toBeInTheDocument()
    expect(screen.getByTestId('receipt-contact')).toHaveValue('')
    expect(screen.getByPlaceholderText('What was it for?')).toHaveValue('')
    expect(held()).toEqual(NO_DETAILS)
  })

  it('takes who was paid and a note as typed', async () => {
    mockServer(ROUTES)
    const { user } = renderScreen(<Harness />)
    await user.type(screen.getByLabelText('Paid to'), 'Bluebird Coffee')
    await user.type(screen.getByPlaceholderText('What was it for?'), 'Lunch with Sam')
    expect(held()).toMatchObject({ contact: 'Bluebird Coffee', note: 'Lunch with Sam' })
  })

  it('picks a category from the expense categories', async () => {
    const server = mockServer(ROUTES)
    const { user } = renderScreen(<Harness />)
    await user.click(screen.getByRole('button', { name: /^Category/ }))
    const picker = within(await screen.findByRole('dialog', { name: 'Category' }))
    expect(picker.getAllByRole('radio').map((row) => row.textContent)).toEqual(['Meals', 'Office Supplies'])
    await user.click(picker.getByRole('radio', { name: 'Meals' }))
    expect(held().category).toBe('Meals')
    expect(screen.getByRole('button', { name: 'Category: Meals' })).toBeInTheDocument()
    // A receipt is money going out, so income categories are not asked for.
    expect(server.calls(CATEGORIES)[0].query.type).toBe('expense')
  })

  it('offers "No category" only when one is chosen, and clears it', async () => {
    mockServer(ROUTES)
    const { user } = renderScreen(<Harness start={{ ...NO_DETAILS, category: 'Meals' }} />)
    await user.click(screen.getByRole('button', { name: 'Category: Meals' }))
    const picker = within(await screen.findByRole('dialog', { name: 'Category' }))
    expect(picker.getByRole('radio', { name: 'Meals' })).toHaveAttribute('aria-checked', 'true')
    await user.click(picker.getByRole('radio', { name: 'No category' }))
    expect(held().category).toBe('')
  })

  it('keeps the category when the picker is cancelled', async () => {
    mockServer(ROUTES)
    const { user } = renderScreen(<Harness start={{ ...NO_DETAILS, category: 'Meals' }} />)
    await user.click(screen.getByRole('button', { name: 'Category: Meals' }))
    await user.click(await screen.findByTestId('picker-cancel'))
    expect(held().category).toBe('Meals')
  })

  it('adds a category that is typed and picks it', async () => {
    const server = mockServer({ ...ROUTES, 'POST /api/v3/1/categories': json({ id: 9, account_id: 1, name: 'Parking', type: '1' }) })
    const { user } = renderScreen(<Harness />)
    await user.click(screen.getByRole('button', { name: /^Category/ }))
    await user.type(await screen.findByRole('searchbox'), 'Parking')
    await user.click(screen.getByTestId('picker-add'))
    await waitFor(() => expect(held().category).toBe('Parking'))
    expect(server.calls('POST /api/v3/1/categories')[0].body).toEqual({ name: 'Parking', type: '1' })
  })

  it('shows the server\'s refusal of a new category in the picker', async () => {
    mockServer({ ...ROUTES, 'POST /api/v3/1/categories': failFields({ name: 'Category name is already in use.' }) })
    const { user } = renderScreen(<Harness />)
    await user.click(screen.getByRole('button', { name: /^Category/ }))
    await user.type(await screen.findByRole('searchbox'), 'Meal')
    await user.click(screen.getByTestId('picker-add'))
    expect(await screen.findByText('Category name is already in use.')).toBeInTheDocument()
    expect(held().category).toBe('')
  })

  it('picks several labels', async () => {
    mockServer(ROUTES)
    const { user } = renderScreen(<Harness />)
    await user.click(screen.getByRole('button', { name: /^Labels/ }))
    const picker = within(await screen.findByRole('dialog', { name: 'Labels' }))
    await user.click(picker.getByRole('checkbox', { name: 'Client A' }))
    await user.click(picker.getByRole('checkbox', { name: 'Tax Deductible' }))
    await user.click(picker.getByTestId('picker-confirm'))
    expect(held().labels).toEqual(['Client A', 'Tax Deductible'])
    expect(screen.getByRole('button', { name: 'Labels: Client A, Tax Deductible' })).toBeInTheDocument()
  })

  it('opens the labels with the chosen ones marked, and can take one off', async () => {
    mockServer(ROUTES)
    const { user } = renderScreen(<Harness start={{ ...NO_DETAILS, labels: ['Client A', 'Tax Deductible'] }} />)
    await user.click(screen.getByRole('button', { name: /^Labels/ }))
    const picker = within(await screen.findByRole('dialog', { name: 'Labels' }))
    expect(picker.getByRole('checkbox', { name: 'Client A' })).toHaveAttribute('aria-checked', 'true')
    await user.click(picker.getByRole('checkbox', { name: 'Client A' }))
    await user.click(picker.getByTestId('picker-confirm'))
    expect(held().labels).toEqual(['Tax Deductible'])
  })

  it('adds a label that is typed', async () => {
    const server = mockServer({ ...ROUTES, 'POST /api/v3/1/labels': json({ id: 8, account_id: 1, name: 'Trip to Bend', count: 0 }) })
    const { user } = renderScreen(<Harness />)
    await user.click(screen.getByRole('button', { name: /^Labels/ }))
    await user.type(await screen.findByRole('searchbox'), 'Trip to Bend')
    await user.click(screen.getByTestId('picker-add'))
    await user.click(await screen.findByTestId('picker-confirm'))
    expect(held().labels).toEqual(['Trip to Bend'])
    expect(server.calls('POST /api/v3/1/labels')[0].body).toEqual({ name: 'Trip to Bend' })
  })

  it('says so when the categories cannot be loaded, and opens no picker', async () => {
    mockServer({ ...ROUTES, [CATEGORIES]: fail('The server is having a bad day.', 500) })
    const { user } = renderScreen(<Harness />)
    await user.click(screen.getByRole('button', { name: /^Category/ }))
    expect(await screen.findByTestId('dialog-message')).toHaveTextContent('The server is having a bad day.')
    expect(screen.queryByTestId('picker')).toBeNull()
  })

  it('says so when the labels cannot be loaded', async () => {
    mockServer({ ...ROUTES, [LABELS]: fail('The server is having a bad day.', 500) })
    const { user } = renderScreen(<Harness />)
    await user.click(screen.getByRole('button', { name: /^Labels/ }))
    expect(await screen.findByTestId('dialog-message')).toHaveTextContent('The server is having a bad day.')
  })

  it('waits for a slow list under the loading card', async () => {
    let release: (reply: ReturnType<typeof page>) => void = () => {}
    mockServer({ ...ROUTES, [CATEGORIES]: () => new Promise((resolve) => (release = resolve)) })
    const { user } = renderScreen(<Harness />)
    await user.click(screen.getByRole('button', { name: /^Category/ }))
    expect(await screen.findByTestId('loading')).toHaveTextContent('Getting your categories…')
    release(ROUTES[CATEGORIES])
    expect(await screen.findByRole('dialog', { name: 'Category' })).toBeInTheDocument()
    expect(screen.queryByTestId('loading')).toBeNull()
  })
})
