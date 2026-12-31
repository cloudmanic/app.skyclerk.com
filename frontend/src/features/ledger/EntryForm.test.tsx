//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { contactFixture, entryFixture, fileFixture, labelFixture, rawEntryFixture } from '../../api/testing'
import type { LedgerEntry } from '../../api/types'
import type { EntryType } from '../../app/shell-context'
import { toDayString, toServerDate } from '../../lib/dates'
import type { MoneyFormat } from '../../lib/money'
import { renderScreen } from '../../test/render'
import { fail, failFields, json, mockServer, page, type Handler, type Reply } from '../../test/server'
import { EntryForm } from './EntryForm'
import { API } from './testing'

const ACME = contactFixture({ id: 61, name: 'Acme', first_name: 'Jane', last_name: 'Doe', email: 'jane@acme.test' })
const DEPOT = contactFixture({ id: 51, name: 'Home Depot' })
const CATEGORIES = [
  { id: 9, account_id: 1, name: 'Supplies', type: '1', count: 4 },
  { id: 10, account_id: 1, name: 'Travel costs', type: '1', count: 0 },
  { id: 3, account_id: 1, name: 'Sales', type: '2', count: 7 },
]
const LABELS = [labelFixture({ id: 4, name: 'Shop' }), labelFixture({ id: 7, name: 'Travel' })]

const LEDGER = `POST ${API}/ledger`

/** The endpoints the editor reads, and an add that answers with what was sent plus an id. */
function routes(more: Record<string, Handler> = {}): Record<string, Handler> {
  return {
    [`GET ${API}/contacts`]: (request) => page([ACME, DEPOT].filter((contact) => contact.name.toLowerCase().includes((request.query.search ?? '').toLowerCase())), { limit: 50 }),
    [`GET ${API}/categories`]: (request) => page(CATEGORIES.filter((category) => !request.query.type || category.type === (request.query.type === 'income' ? '2' : '1')), { limit: 500 }),
    [`GET ${API}/labels`]: page(LABELS, { limit: 500 }),
    [LEDGER]: (request) => json({ ...rawEntryFixture(), ...(request.body as object), id: 950 }),
    ...more,
  }
}

interface FormOptions {
  type?: EntryType
  entry?: LedgerEntry
  money?: MoneyFormat
  route?: string
}

/** Draws the editor and returns the spy that closes its sheet. */
function renderForm({ type = 'expense', entry, money, route = '/' }: FormOptions = {}) {
  const onClose = vi.fn()
  const view = renderScreen(<EntryForm type={type} entry={entry} onClose={onClose} />, { route, money })
  return { ...view, onClose }
}

type View = ReturnType<typeof renderForm>

/** Picks a contact from the list inside the sheet. */
async function pickContact(user: View['user'], id: number) {
  await user.click(screen.getByRole('button', { name: /^Contact/ }))
  await user.click(await screen.findByTestId(`contact-${id}`))
}

/** Picks a category from the picker. */
async function pickCategory(user: View['user'], name: string) {
  await user.click(screen.getByRole('button', { name: /^Category/ }))
  await user.click(await within(await screen.findByTestId('picker')).findByRole('radio', { name }))
}

/** Fills in what every entry needs. */
async function fillBasics(user: View['user'], amount: string, contactId: number, category: string) {
  await user.type(screen.getByLabelText('Amount'), amount)
  await pickContact(user, contactId)
  await pickCategory(user, category)
}

/** Makes the page say it is as wide as a desk, or as narrow as a phone. */
function stubWide(wide: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({ matches: wide, media: query }) as MediaQueryList)
}

beforeEach(() => {
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview')
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue()
})

afterEach(() => vi.restoreAllMocks())

describe('EntryForm: adding', () => {
  it('adds income: a positive amount, the income kind, the whole contact, today', async () => {
    const server = mockServer(routes())
    stubWide(false)
    const { user, onClose, location } = renderForm({ type: 'income' })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('You earned')
    expect(screen.getByText('New entry')).toBeInTheDocument()
    expect(screen.getByTestId('entry-save')).toHaveTextContent('Save income')
    expect(screen.getByRole('button', { name: 'Contact: Who paid you?' })).toBeInTheDocument()
    await fillBasics(user, '1,250.50', 61, 'Sales')
    await user.click(screen.getByTestId('entry-save'))

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(server.calls(LEDGER)[0].body).toEqual({
      date: toServerDate(toDayString(new Date())),
      amount: 1250.5,
      note: '',
      lat: 0,
      lon: 0,
      contact: { id: 61, name: 'Acme', first_name: 'Jane', last_name: 'Doe', email: 'jane@acme.test' },
      category: { id: 3, name: 'Sales', type: '2' },
      labels: [],
      files: [],
    })
    expect(await screen.findByTestId('toast')).toHaveTextContent('Saved')
    // On a phone the list is what the user comes back to.
    expect(location()).toBe('/')
    expect(server.calls(`GET ${API}/categories`)[0].query.type).toBe('income')
  })

  it('adds an expense: the amount goes out below zero, with labels and a note', async () => {
    const server = mockServer(routes())
    const { user, onClose } = renderForm({ type: 'expense' })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('You spent')
    expect(screen.getByTestId('entry-save')).toHaveTextContent('Save expense')
    expect(screen.getByRole('button', { name: 'Contact: Who got paid?' })).toBeInTheDocument()
    await fillBasics(user, '84.12', 51, 'Supplies')
    await user.click(screen.getByRole('button', { name: /^Labels/ }))
    const picker = await screen.findByTestId('picker')
    await user.click(within(picker).getByRole('checkbox', { name: 'Travel' }))
    await user.click(within(picker).getByRole('checkbox', { name: 'Shop' }))
    await user.click(screen.getByTestId('picker-confirm'))
    await user.type(screen.getByLabelText('Note'), 'Shelving')
    await user.click(screen.getByTestId('entry-save'))

    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(server.calls(LEDGER)[0].body).toMatchObject({
      amount: -84.12,
      note: 'Shelving',
      contact: { id: 51, name: 'Home Depot' },
      category: { id: 9, name: 'Supplies', type: '1' },
      labels: [
        { id: 7, name: 'Travel' },
        { id: 4, name: 'Shop' },
      ],
    })
  })

  it('shows a new entry beside the list at once on a wide window', async () => {
    mockServer(routes())
    stubWide(true)
    const { user, location } = renderForm({ route: '/ledger?type=expense' })
    await fillBasics(user, '5', 51, 'Supplies')
    await user.click(screen.getByTestId('entry-save'))
    await waitFor(() => expect(location()).toBe('/ledger/950?type=expense'))
  })

  it('does not carry another screen\'s address into the ledger', async () => {
    mockServer(routes())
    stubWide(true)
    const { user, location } = renderForm({ route: '/reports?from=2026-01-01' })
    await fillBasics(user, '5', 51, 'Supplies')
    await user.click(screen.getByTestId('entry-save'))
    await waitFor(() => expect(location()).toBe('/ledger/950'))
  })

  it('reads the amount and shows the money sign the way the business writes them', async () => {
    const server = mockServer(routes())
    const { user, onClose } = renderForm({ money: { currency: 'EUR', locale: 'de-DE' } })
    expect(screen.getByLabelText('Amount').previousElementSibling).toHaveTextContent('€')
    await fillBasics(user, '1.234,5', 51, 'Supplies')
    await user.click(screen.getByTestId('entry-save'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(server.calls(LEDGER)[0].body).toMatchObject({ amount: -1234.5 })
  })

  it('saves the day that was picked, at noon', async () => {
    const server = mockServer(routes())
    const { user, onClose } = renderForm()
    await fillBasics(user, '5', 51, 'Supplies')
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-03' } })
    await user.click(screen.getByTestId('entry-save'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(server.calls(LEDGER)[0].body).toMatchObject({ date: toServerDate('2026-11-03') })
  })
})

describe('EntryForm: the way the money went', () => {
  it('flips from an expense to income, drops the expense category and keeps the rest', async () => {
    const server = mockServer(routes())
    const { user, onClose } = renderForm({ type: 'expense' })
    await fillBasics(user, '40', 51, 'Supplies')
    await user.click(screen.getByRole('tab', { name: 'Money in' }))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('You earned')
    expect(screen.getByRole('button', { name: 'Category: What was it for?' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Contact/ })).toHaveTextContent('Home Depot')
    expect(screen.getByLabelText('Amount')).toHaveValue('40')
    expect(screen.getByTestId('entry-save')).toHaveTextContent('Save income')

    // Only income categories are on offer now.
    await user.click(screen.getByRole('button', { name: /^Category/ }))
    const picker = await screen.findByTestId('picker')
    expect(await within(picker).findByRole('radio', { name: 'Sales' })).toBeInTheDocument()
    expect(within(picker).queryByRole('radio', { name: 'Supplies' })).not.toBeInTheDocument()
    await user.click(within(picker).getByRole('radio', { name: 'Sales' }))
    await user.click(screen.getByTestId('entry-save'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(server.calls(LEDGER)[0].body).toMatchObject({ amount: 40, category: { id: 3, type: '2' } })
  })

  it('keeps the category when the type is set to what it already is', async () => {
    mockServer(routes())
    const { user } = renderForm({ type: 'expense' })
    await pickCategory(user, 'Supplies')
    await user.click(screen.getByRole('tab', { name: 'Money out' }))
    expect(screen.getByRole('button', { name: 'Category: Supplies' })).toBeInTheDocument()
  })
})

describe('EntryForm: checking and refusals', () => {
  it('names every missing field and does not call the server', async () => {
    const server = mockServer(routes())
    const { user, onClose } = renderForm()
    await user.click(screen.getByTestId('entry-save'))
    expect(screen.getByText('Please enter an amount above zero.')).toBeInTheDocument()
    expect(screen.getByText('Please choose a contact.')).toBeInTheDocument()
    expect(screen.getByText('Please choose a category.')).toBeInTheDocument()
    expect(screen.getByLabelText('Amount')).toHaveAttribute('aria-invalid', 'true')
    expect(server.calls(LEDGER)).toHaveLength(0)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('takes a message away as soon as its field is filled in', async () => {
    mockServer(routes())
    const { user } = renderForm()
    await user.click(screen.getByTestId('entry-save'))
    await user.type(screen.getByLabelText('Amount'), '5')
    expect(screen.queryByText('Please enter an amount above zero.')).not.toBeInTheDocument()
    await pickContact(user, 51)
    expect(screen.queryByText('Please choose a contact.')).not.toBeInTheDocument()
    expect(screen.getByText('Please choose a category.')).toBeInTheDocument()
  })

  it('refuses zero and words as an amount', async () => {
    const server = mockServer(routes())
    const { user } = renderForm()
    await fillBasics(user, '0.00', 51, 'Supplies')
    await user.click(screen.getByTestId('entry-save'))
    expect(screen.getByText('Please enter an amount above zero.')).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Amount'))
    await user.type(screen.getByLabelText('Amount'), 'abc')
    await user.click(screen.getByTestId('entry-save'))
    expect(screen.getByText('Please enter an amount above zero.')).toBeInTheDocument()
    expect(server.calls(LEDGER)).toHaveLength(0)
  })

  it('shows what the server refuses next to the field it names', async () => {
    mockServer(routes({ [LEDGER]: failFields({ amount: 'The amount is too large.', category: 'This category was deleted.' }) }))
    const { user, onClose } = renderForm()
    await fillBasics(user, '5', 51, 'Supplies')
    await user.click(screen.getByTestId('entry-save'))
    expect(await screen.findByText('The amount is too large.')).toBeInTheDocument()
    expect(screen.getByText('This category was deleted.')).toBeInTheDocument()
    expect(screen.queryByTestId('form-error')).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByTestId('entry-save')).toBeEnabled()
  })

  it('shows any other refusal on its own, and can be saved again', async () => {
    const server = mockServer(routes({ [LEDGER]: fail('Your trial has ended.', 402) }))
    const { user, onClose } = renderForm()
    await fillBasics(user, '5', 51, 'Supplies')
    await user.click(screen.getByTestId('entry-save'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('Your trial has ended.')
    server.on(routes())
    await user.click(screen.getByTestId('entry-save'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(server.calls(LEDGER)).toHaveLength(2)
  })

  it('saves once however often the button is pressed', async () => {
    let answer: (reply: Reply) => void = () => {}
    const server = mockServer(routes({ [LEDGER]: () => new Promise<Reply>((resolve) => (answer = resolve)) }))
    const { user, onClose } = renderForm()
    await fillBasics(user, '5', 51, 'Supplies')
    await user.dblClick(screen.getByTestId('entry-save'))
    expect(screen.getByTestId('entry-save')).toBeDisabled()
    await user.click(screen.getByTestId('entry-save'))
    expect(server.calls(LEDGER)).toHaveLength(1)
    answer(json(rawEntryFixture({ id: 950 })))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })
})

describe('EntryForm: contacts, categories and labels', () => {
  it('searches the contacts on the server and comes back with the one picked', async () => {
    const server = mockServer(routes())
    const { user } = renderForm()
    await user.click(screen.getByRole('button', { name: /^Contact/ }))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Who got paid?')
    await screen.findByTestId('contact-61')
    await user.type(screen.getByRole('searchbox', { name: 'Search contacts' }), 'depot')
    await waitFor(() => expect(screen.queryByTestId('contact-61')).not.toBeInTheDocument())
    expect(server.calls(`GET ${API}/contacts`).at(-1)?.query.search).toBe('depot')
    await user.click(screen.getByTestId('contact-51'))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('You spent')
    expect(screen.getByRole('button', { name: /^Contact/ })).toHaveTextContent('Home Depot')
  })

  it('shows the person behind a picked company', async () => {
    mockServer(routes())
    const { user } = renderForm()
    await pickContact(user, 61)
    expect(screen.getByRole('button', { name: /^Contact/ })).toHaveTextContent('Acme')
    expect(screen.getByRole('button', { name: /^Contact/ })).toHaveTextContent('Jane Doe')
  })

  it('adds a new contact without losing the entry, and uses it', async () => {
    const zebra = contactFixture({ id: 77, name: 'Zebra Supply', email: 'hi@zebra.test' })
    const server = mockServer(routes({ [`POST ${API}/contacts`]: json(zebra) }))
    const { user, onClose } = renderForm()
    await user.type(screen.getByLabelText('Amount'), '12')
    await user.click(screen.getByRole('button', { name: /^Contact/ }))
    await user.type(await screen.findByRole('searchbox'), 'Zebra Supply')
    await user.click(screen.getByTestId('contact-add-new'))
    expect(screen.getByLabelText('Company')).toHaveValue('Zebra Supply')
    await user.type(screen.getByLabelText('Email'), 'hi@zebra.test')
    await user.click(screen.getByTestId('contact-save'))

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('You spent')
    expect(screen.getByRole('button', { name: /^Contact/ })).toHaveTextContent('Zebra Supply')
    expect(screen.getByLabelText('Amount')).toHaveValue('12')
    expect(server.calls(`POST ${API}/contacts`)[0].body).toMatchObject({ name: 'Zebra Supply', email: 'hi@zebra.test' })
    await pickCategory(user, 'Supplies')
    await user.click(screen.getByTestId('entry-save'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(server.calls(LEDGER)[0].body).toMatchObject({ contact: { id: 77, name: 'Zebra Supply', email: 'hi@zebra.test' } })
  })

  it('steps back from the new contact to the list, and from the list to the entry', async () => {
    mockServer(routes())
    const { user, onClose } = renderForm()
    await user.click(screen.getByRole('button', { name: /^Contact/ }))
    await user.click(screen.getByTestId('contact-add-new'))
    expect(screen.getByLabelText('Company')).toBeInTheDocument()
    await user.click(screen.getByTestId('close'))
    expect(screen.getByRole('searchbox', { name: 'Search contacts' })).toBeInTheDocument()
    await user.click(screen.getByTestId('close'))
    expect(screen.getByLabelText('Amount')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('adds a new category of the entry\'s kind from the picker and uses it', async () => {
    const server = mockServer(routes({ [`POST ${API}/categories`]: json({ id: 40, account_id: 1, name: 'Fuel', type: '1', count: 0 }) }))
    const { user, onClose } = renderForm({ type: 'expense' })
    await user.type(screen.getByLabelText('Amount'), '30')
    await pickContact(user, 51)
    await user.click(screen.getByRole('button', { name: /^Category/ }))
    await user.type(await within(await screen.findByTestId('picker')).findByRole('searchbox'), 'Fuel')
    await user.click(screen.getByTestId('picker-add'))
    expect(await screen.findByRole('button', { name: 'Category: Fuel' })).toBeInTheDocument()
    expect(server.calls(`POST ${API}/categories`)[0].body).toEqual({ name: 'Fuel', type: '1' })
    await user.click(screen.getByTestId('entry-save'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(server.calls(LEDGER)[0].body).toMatchObject({ category: { id: 40, name: 'Fuel', type: '1' } })
  })

  it('adds a new label from the picker and uses it with the ones ticked', async () => {
    const server = mockServer(routes({ [`POST ${API}/labels`]: json(labelFixture({ id: 41, name: 'Q4' })) }))
    const { user, onClose } = renderForm()
    await fillBasics(user, '30', 51, 'Supplies')
    await user.click(screen.getByRole('button', { name: /^Labels/ }))
    const picker = await screen.findByTestId('picker')
    await user.click(within(picker).getByRole('checkbox', { name: 'Shop' }))
    await user.type(within(picker).getByRole('searchbox'), 'Q4')
    await user.click(screen.getByTestId('picker-add'))
    await waitFor(() => expect(server.calls(`POST ${API}/labels`)).toHaveLength(1))
    await user.click(screen.getByTestId('picker-confirm'))
    expect(screen.getByRole('button', { name: /^Labels/ })).toHaveTextContent('Shop')
    expect(screen.getByRole('button', { name: /^Labels/ })).toHaveTextContent('Q4')
    expect(server.calls(`POST ${API}/labels`)[0].body).toEqual({ name: 'Q4' })
    await user.click(screen.getByTestId('entry-save'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect((server.calls(LEDGER)[0].body as { labels: unknown[] }).labels).toEqual([
      { id: 4, name: 'Shop' },
      { id: 41, name: 'Q4' },
    ])
  })

  it('keeps the labels as they were when the picker is cancelled', async () => {
    mockServer(routes())
    const { user } = renderForm({ entry: entryFixture() })
    await user.click(screen.getByRole('button', { name: /^Labels/ }))
    await user.click(within(await screen.findByTestId('picker')).getByRole('checkbox', { name: 'Shop' }))
    await user.click(screen.getByTestId('picker-cancel'))
    expect(screen.getByRole('button', { name: /^Labels/ })).toHaveTextContent('Shop')
  })
})

describe('EntryForm: receipts and files', () => {
  const FILES = `POST ${API}/files`

  it('uploads a chosen file and attaches it when the entry is saved', async () => {
    const server = mockServer(routes({ [FILES]: json(fileFixture({ id: 300, name: '300_scan.png', type: 'image/png' })) }))
    const { user, onClose } = renderForm()
    await fillBasics(user, '30', 51, 'Supplies')
    await user.upload(screen.getByTestId('files-input'), new File(['pixels'], 'scan.png', { type: 'image/png' }))
    await waitFor(() => expect(screen.getByTestId('upload')).toHaveAttribute('data-status', 'saved'))
    expect(((server.calls(FILES)[0].body as FormData).get('file') as File).name).toBe('scan.png')
    await user.click(screen.getByTestId('entry-save'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(server.calls(LEDGER)[0].body).toMatchObject({ files: [{ id: 300 }] })
  })

  it('uploads several files and leaves out the one taken off before saving', async () => {
    let next = 300
    const server = mockServer(routes({ [FILES]: () => json(fileFixture({ id: next, name: `${next++}.png`, type: 'image/png' })) }))
    const { user, onClose } = renderForm()
    await fillBasics(user, '30', 51, 'Supplies')
    await user.upload(screen.getByTestId('files-input'), [new File(['a'], 'a.png', { type: 'image/png' }), new File(['b'], 'b.png', { type: 'image/png' })])
    await waitFor(() => expect(screen.getAllByTestId('upload').map((tile) => tile.getAttribute('data-status'))).toEqual(['saved', 'saved']))
    await user.click(screen.getByRole('button', { name: 'Remove 300.png' }))
    expect(screen.getAllByTestId('upload')).toHaveLength(1)
    await user.click(screen.getByTestId('entry-save'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(server.calls(LEDGER)[0].body).toMatchObject({ files: [{ id: 301 }] })
  })

  it('says why a file was not added, and asks before saving without it', async () => {
    const server = mockServer(routes({ [FILES]: failFields({ file: 'The file is too large.' }) }))
    const { user, onClose } = renderForm()
    await fillBasics(user, '30', 51, 'Supplies')
    await user.upload(screen.getByTestId('files-input'), new File(['pixels'], 'huge.png', { type: 'image/png' }))
    await waitFor(() => expect(screen.getByTestId('upload')).toHaveAttribute('data-status', 'failed'))
    expect(screen.getByText('The file is too large.')).toBeInTheDocument()

    await user.click(screen.getByTestId('entry-save'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Save without it?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('One file could not be added.')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(server.calls(LEDGER)).toHaveLength(0)

    await user.click(screen.getByTestId('entry-save'))
    await user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(server.calls(LEDGER)[0].body).toMatchObject({ files: [] })
  })

  it('waits for a file that is still on its way', async () => {
    let answer: (reply: Reply) => void = () => {}
    const server = mockServer(routes({ [FILES]: () => new Promise<Reply>((resolve) => (answer = resolve)) }))
    const { user, onClose } = renderForm()
    await fillBasics(user, '30', 51, 'Supplies')
    await user.upload(screen.getByTestId('files-input'), new File(['pixels'], 'scan.png', { type: 'image/png' }))
    await waitFor(() => expect(screen.getByTestId('upload')).toHaveAttribute('data-status', 'sending'))
    await user.click(screen.getByTestId('entry-save'))
    expect(screen.getByTestId('form-error')).toHaveTextContent('A file is still uploading. Save once it is done.')
    expect(server.calls(LEDGER)).toHaveLength(0)
    answer(json(fileFixture({ id: 300, name: 'scan.png', type: 'image/png' })))
    await waitFor(() => expect(screen.getByTestId('upload')).toHaveAttribute('data-status', 'saved'))
    await user.click(screen.getByTestId('entry-save'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(server.calls(LEDGER)[0].body).toMatchObject({ files: [{ id: 300 }] })
  })
})

describe('EntryForm: leaving', () => {
  it('closes at once when nothing was filled in', async () => {
    mockServer(routes())
    const { user, onClose } = renderForm()
    await user.click(screen.getByTestId('close'))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('dialog')).not.toBeInTheDocument()
  })

  it('asks before it throws away what was typed, and stays when told to', async () => {
    mockServer(routes())
    const { user, onClose } = renderForm()
    await user.type(screen.getByLabelText('Amount'), '12')
    await user.click(screen.getByTestId('close'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Leave without saving?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('What you filled in will be lost.')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Amount')).toHaveValue('12')
  })

  it('leaves when told to', async () => {
    mockServer(routes())
    const { user, onClose } = renderForm()
    await user.type(screen.getByLabelText('Note'), 'half a thought')
    await user.keyboard('{Escape}')
    await user.click(await screen.findByTestId('dialog-confirm'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('asks when only the type was flipped or a file was added', async () => {
    mockServer(routes({ [`POST ${API}/files`]: json(fileFixture({ id: 300 })) }))
    const { user, onClose } = renderForm()
    await user.upload(screen.getByTestId('files-input'), new File(['pixels'], 'scan.png', { type: 'image/png' }))
    await user.click(screen.getByTestId('close'))
    expect(await screen.findByTestId('dialog-title')).toHaveTextContent('Leave without saving?')
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('EntryForm: changing an entry', () => {
  const STORED = entryFixture({
    date: new Date(2026, 11, 14, 12).toISOString(),
    labels: [labelFixture({ id: 4, name: 'Shop' })],
    files: [fileFixture({ id: 120 }), fileFixture({ id: 121, name: 'lunch.jpg', type: 'image/jpeg' })],
    lat: 44.05,
    lon: -121.31,
    added_by_id: 7,
  })
  const SAVE = `PUT ${API}/ledger/912`

  /** The endpoints of a save: the server echoes the body, and the entry is read again after. */
  function saveRoutes(more: Record<string, Handler> = {}) {
    return routes({ [SAVE]: (request) => json(request.body), [`GET ${API}/ledger/912`]: json(rawEntryFixture()), ...more })
  }

  it('starts with everything the entry has', () => {
    mockServer(saveRoutes())
    renderForm({ entry: STORED })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('You spent')
    expect(screen.getByText('Edit entry')).toBeInTheDocument()
    expect(screen.getByTestId('entry-save')).toHaveTextContent('Save changes')
    expect(screen.getByLabelText('Amount')).toHaveValue('84.12')
    expect(screen.getByRole('button', { name: /^Contact/ })).toHaveTextContent('Home Depot')
    expect(screen.getByRole('button', { name: 'Category: Supplies' })).toBeInTheDocument()
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-14')
    expect(screen.getByRole('button', { name: /^Labels/ })).toHaveTextContent('Shop')
    expect(screen.getByLabelText('Note')).toHaveValue('Shelving for the shop')
    expect(screen.getAllByTestId('upload').map((tile) => tile.textContent)).toEqual([expect.stringContaining('receipt.pdf'), expect.stringContaining('lunch.jpg')])
  })

  it('closes without a question when nothing was changed', async () => {
    mockServer(saveRoutes())
    const { user, onClose } = renderForm({ entry: STORED })
    await user.click(screen.getByTestId('close'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('saves the whole entry: its id and maker, the new labels, the files that are left, its place', async () => {
    const server = mockServer(saveRoutes({ [`POST ${API}/files`]: json(fileFixture({ id: 300, name: 'new.png', type: 'image/png' })) }))
    stubWide(true)
    const { user, onClose, location } = renderForm({ entry: STORED, route: '/ledger/912' })
    await user.clear(screen.getByLabelText('Amount'))
    await user.type(screen.getByLabelText('Amount'), '90')
    await user.click(screen.getByRole('button', { name: /^Labels/ }))
    const picker = await screen.findByTestId('picker')
    await user.click(within(picker).getByRole('checkbox', { name: 'Shop' }))
    await user.click(within(picker).getByRole('checkbox', { name: 'Travel' }))
    await user.click(screen.getByTestId('picker-confirm'))
    await user.click(screen.getByRole('button', { name: 'Remove receipt.pdf' }))
    await user.upload(screen.getByTestId('files-input'), new File(['pixels'], 'new.png', { type: 'image/png' }))
    await waitFor(() => expect(screen.getAllByTestId('upload').map((tile) => tile.getAttribute('data-status'))).toEqual(['saved', 'saved']))
    await user.click(screen.getByTestId('entry-save'))

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(server.calls(SAVE)[0].body).toEqual({
      id: 912,
      added_by_id: 7,
      date: toServerDate('2026-12-14'),
      amount: -90,
      note: 'Shelving for the shop',
      lat: 44.05,
      lon: -121.31,
      contact: { id: 51, name: 'Home Depot', first_name: '', last_name: '', email: '' },
      category: { id: 9, name: 'Supplies', type: '1' },
      labels: [{ id: 7, name: 'Travel' }],
      files: [{ id: 121 }, { id: 300 }],
    })
    expect(server.calls(LEDGER)).toHaveLength(0)
    expect(await screen.findByTestId('toast')).toHaveTextContent('Saved')
    // A changed entry is already on screen, so the address stays.
    expect(location()).toBe('/ledger/912')
  })

  it('turns an expense into income, with a new category', async () => {
    const server = mockServer(saveRoutes())
    const { user, onClose } = renderForm({ entry: STORED })
    await user.click(screen.getByRole('tab', { name: 'Money in' }))
    await user.click(screen.getByTestId('entry-save'))
    expect(screen.getByText('Please choose a category.')).toBeInTheDocument()
    await pickCategory(user, 'Sales')
    await user.click(screen.getByTestId('entry-save'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(server.calls(SAVE)[0].body).toMatchObject({ amount: 84.12, category: { id: 3, name: 'Sales', type: '2' } })
  })

  it('shows what the server refuses on a save and keeps the sheet open', async () => {
    mockServer(saveRoutes({ [SAVE]: fail('Ledger entry not found.') }))
    const { user, onClose } = renderForm({ entry: STORED })
    await user.type(screen.getByLabelText('Note'), ' again')
    await user.click(screen.getByTestId('entry-save'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('Ledger entry not found.')
    expect(onClose).not.toHaveBeenCalled()
  })
})
