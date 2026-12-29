//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { fail, failFields, json, mockServer, NO_CONTENT, page, type Handler } from '../../test/server'
import { CategoriesLabelsScreen } from './CategoriesLabelsScreen'
import { at } from './testData'

const CATEGORIES = `GET ${at('/categories')}`
const LABELS = `GET ${at('/labels')}`

const SALES = { id: 1, name: 'Sales', type: 'income', count: 12 }
const INTEREST = { id: 2, name: 'Interest', type: 'income', count: 0 }
const RENT = { id: 3, name: 'Rent', type: 'expense', count: 1 }
const TRAVEL = { id: 4, name: 'Travel', type: 'expense', count: 0 }
const CLIENT = { id: 5, name: 'Client A', count: 3 }
const TAXES = { id: 6, name: 'Tax 2026', count: 0 }

/** Draws the screen once the three lists have loaded. */
async function renderSorting(routes: Record<string, Handler> = {}, route = '/settings/categories-labels') {
  const server = mockServer({ [CATEGORIES]: page([SALES, INTEREST, RENT, TRAVEL]), [LABELS]: page([CLIENT, TAXES]), ...routes })
  const rendered = renderScreen(<CategoriesLabelsScreen />, { route })
  await screen.findByTestId('group-income')
  return { server, ...rendered }
}

/** Types into the name field of the open dialog and presses its main button. */
async function answer(user: UserEvent, text: string) {
  const field = within(screen.getByTestId('dialog')).getByLabelText('Name')
  await user.clear(field)
  if (text) await user.type(field, text)
  await user.click(screen.getByTestId('dialog-confirm'))
}

describe('CategoriesLabelsScreen', () => {
  it('shows the three lists with how much each item is used', async () => {
    await renderSorting()
    const income = screen.getByTestId('group-income')
    expect(within(income).getByRole('heading')).toHaveTextContent('Income categories')
    expect(screen.getByTestId('income-1')).toHaveTextContent('Sales')
    expect(screen.getByTestId('income-1')).toHaveTextContent('In use by 12 entries')
    expect(screen.getByTestId('income-2')).toHaveTextContent('Not used yet')
    expect(within(screen.getByTestId('group-expense')).getByRole('heading')).toHaveTextContent('Expense categories')
    expect(screen.getByTestId('expense-3')).toHaveTextContent('In use by 1 entry')
    expect(within(screen.getByTestId('group-labels')).getByRole('heading')).toHaveTextContent('Labels')
    expect(screen.getByTestId('labels-5')).toHaveTextContent('3 entries')
    expect(screen.getByTestId('labels-6')).toHaveTextContent('Not used yet')
  })

  it('shows one list at a time on a phone, picked by the tab in the address', async () => {
    const { user, location } = await renderSorting()
    expect(screen.getByTestId('group-income')).not.toHaveClass('hidden')
    expect(screen.getByTestId('group-expense')).toHaveClass('hidden', 'md:block')
    expect(screen.getByTestId('group-labels')).toHaveClass('hidden', 'md:block')

    await user.click(screen.getByRole('tab', { name: 'Labels' }))
    expect(location()).toBe('/settings/categories-labels?tab=labels')
    expect(screen.getByTestId('group-labels')).not.toHaveClass('hidden')
    expect(screen.getByTestId('group-income')).toHaveClass('hidden')

    await user.click(screen.getByRole('tab', { name: 'Income' }))
    expect(location()).toBe('/settings/categories-labels')
  })

  it('opens the list the address names', async () => {
    await renderSorting({}, '/settings/categories-labels?tab=expense')
    expect(screen.getByTestId('group-expense')).not.toHaveClass('hidden')
    expect(screen.getByRole('tab', { name: 'Expenses' })).toHaveAttribute('aria-selected', 'true')
  })

  it('offers delete only where it can work: a lock on a category in use, a bin on everything else', async () => {
    const { user } = await renderSorting()
    expect(screen.queryByRole('button', { name: 'Delete Sales' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete Rent' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete Interest' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete Travel' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete Client A' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Why Sales cannot be deleted' }))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Sales is in use')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('It is on 12 entries. Move them to another category first, then you can delete it here.')
  })

  it('adds an income category, an expense category and a label, each as its own kind', async () => {
    const { server, user } = await renderSorting({ [`POST ${at('/categories')}`]: json({ id: 9, name: 'Tips', type: 'income' }), [`POST ${at('/labels')}`]: json({ id: 10, name: 'Q4' }) })
    await user.click(screen.getByTestId('sorting-add-income'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Add an income category')
    server.on({ [CATEGORIES]: page([SALES, INTEREST, RENT, TRAVEL, { id: 9, name: 'Tips', type: 'income', count: 0 }]) })
    await answer(user, ' Tips ')
    expect(await screen.findByTestId('toast')).toHaveTextContent('Tips has been added.')
    expect(server.calls(`POST ${at('/categories')}`)[0].body).toEqual({ name: 'Tips', type: '2' })
    expect(await screen.findByTestId('income-9')).toHaveTextContent('Tips')

    await user.click(screen.getByTestId('sorting-add-expense'))
    await answer(user, 'Fuel')
    await waitFor(() => expect(server.calls(`POST ${at('/categories')}`)).toHaveLength(2))
    expect(server.calls(`POST ${at('/categories')}`)[1].body).toEqual({ name: 'Fuel', type: '1' })

    await waitFor(() => expect(screen.queryByTestId('dialog')).not.toBeInTheDocument())
    await user.click(screen.getByTestId('sorting-add-labels'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Add a label')
    await answer(user, 'Q4')
    await waitFor(() => expect(server.calls(`POST ${at('/labels')}`)).toHaveLength(1))
    expect(server.calls(`POST ${at('/labels')}`)[0].body).toEqual({ name: 'Q4' })
  })

  it('asks for a name, and keeps the dialog open with the server’s reason', async () => {
    const { server, user } = await renderSorting({ [`POST ${at('/labels')}`]: failFields({ name: 'Label name is already in use.' }) })
    await user.click(screen.getByTestId('sorting-add-labels'))
    await answer(user, '')
    expect(await within(screen.getByTestId('dialog')).findByRole('alert')).toHaveTextContent('Please enter a name.')
    expect(server.calls(`POST ${at('/labels')}`)).toHaveLength(0)

    await answer(user, 'Client A')
    expect(await within(screen.getByTestId('dialog')).findByRole('alert')).toHaveTextContent('Label name is already in use.')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(screen.queryByTestId('toast')).not.toBeInTheDocument()
  })

  it('renames a category with its kind, and a label', async () => {
    const { server, user } = await renderSorting({ [`PUT ${at('/categories/3')}`]: json({ ...RENT, name: 'Office rent' }), [`PUT ${at('/labels/5')}`]: json({ ...CLIENT, name: 'Client B' }) })
    await user.click(screen.getByRole('button', { name: 'Rename Rent' }))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Rename Rent')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Every entry that uses it shows the new name.')
    expect(within(screen.getByTestId('dialog')).getByLabelText('Name')).toHaveValue('Rent')
    server.on({ [CATEGORIES]: page([SALES, INTEREST, { ...RENT, name: 'Office rent' }, TRAVEL]) })
    await answer(user, 'Office rent')
    expect(await screen.findByTestId('toast')).toHaveTextContent('Renamed.')
    expect(server.calls(`PUT ${at('/categories/3')}`)[0].body).toEqual({ name: 'Office rent', type: '1' })
    expect(await screen.findByText('Office rent')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Rename Client A' }))
    await answer(user, 'Client B')
    await waitFor(() => expect(server.calls(`PUT ${at('/labels/5')}`)).toHaveLength(1))
    expect(server.calls(`PUT ${at('/labels/5')}`)[0].body).toEqual({ name: 'Client B' })
  })

  it('saves nothing for an unchanged name, refuses an empty one and shows a clash', async () => {
    const { server, user } = await renderSorting({ [`PUT ${at('/categories/4')}`]: failFields({ name: 'Category name is already in use.' }) })
    await user.click(screen.getByRole('button', { name: 'Rename Travel' }))
    expect(screen.queryByTestId('dialog-message')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(screen.queryByTestId('dialog')).not.toBeInTheDocument())
    expect(server.calls(`PUT ${at('/categories/4')}`)).toHaveLength(0)
    expect(screen.queryByTestId('toast')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Rename Travel' }))
    await answer(user, '  ')
    expect(await within(screen.getByTestId('dialog')).findByRole('alert')).toHaveTextContent('Please enter a name.')
    await answer(user, 'Rent')
    expect(await within(screen.getByTestId('dialog')).findByRole('alert')).toHaveTextContent('Category name is already in use.')
    expect(server.calls(`PUT ${at('/categories/4')}`)).toHaveLength(1)
  })

  it('deletes an unused category only after a yes', async () => {
    const { server, user } = await renderSorting({ [`DELETE ${at('/categories/4')}`]: NO_CONTENT })
    await user.click(screen.getByRole('button', { name: 'Delete Travel' }))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Delete Travel?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('No entry uses it.')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(server.calls(`DELETE ${at('/categories/4')}`)).toHaveLength(0)

    server.on({ [CATEGORIES]: page([SALES, INTEREST, RENT]) })
    await user.click(screen.getByRole('button', { name: 'Delete Travel' }))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByTestId('toast')).toHaveTextContent('Travel has been deleted.')
    await waitFor(() => expect(screen.queryByTestId('expense-4')).not.toBeInTheDocument())
  })

  it('deletes a label in use after saying what happens to its entries', async () => {
    const { server, user } = await renderSorting({ [`DELETE ${at('/labels/5')}`]: NO_CONTENT })
    await user.click(screen.getByRole('button', { name: 'Delete Client A' }))
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('3 entries carry this label. It comes off all of them, and the entries stay.')
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByTestId('toast')).toHaveTextContent('Client A has been deleted.')
    expect(server.calls(`DELETE ${at('/labels/5')}`)).toHaveLength(1)
  })

  it('explains the server’s refusal to delete a category it still finds in use', async () => {
    const { user } = await renderSorting({ [`DELETE ${at('/categories/2')}`]: fail('Can not delete category. It is in use by one or more ledger entries.') })
    await user.click(screen.getByRole('button', { name: 'Delete Interest' }))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByText('Interest stays')).toBeInTheDocument()
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Can not delete category. It is in use by one or more ledger entries. Move its entries to another category first.')
    expect(screen.getByTestId('income-2')).toBeInTheDocument()
  })

  it('leaves the server to decide about a category that shares its name with the other kind', async () => {
    await renderSorting({ [CATEGORIES]: page([{ id: 7, name: 'Other', type: 'income', count: 4 }, { id: 8, name: 'other', type: 'expense', count: 4 }]) })
    expect(screen.getByRole('button', { name: 'Delete Other' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete other' })).toBeInTheDocument()
    expect(screen.getByTestId('income-7')).toHaveTextContent('4 entries')
    expect(screen.getByTestId('income-7')).not.toHaveTextContent('In use by')
  })

  it('offers a retry when a list does not load', async () => {
    const server = mockServer({ [CATEGORIES]: page([SALES]), [LABELS]: fail('The labels are away.', 500) })
    const { user } = renderScreen(<CategoriesLabelsScreen />, { route: '/settings/categories-labels' })
    expect(screen.getByText('Loading your categories and labels…')).toBeInTheDocument()
    expect(await screen.findByText('The labels are away.')).toBeInTheDocument()
    server.on({ [LABELS]: page([CLIENT]) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('labels-5')).toBeInTheDocument()
  })

  it('still offers the three add rows when every list is empty', async () => {
    await renderSorting({ [CATEGORIES]: page([]), [LABELS]: page([]) })
    for (const id of ['sorting-add-income', 'sorting-add-expense', 'sorting-add-labels']) expect(screen.getByTestId(id)).toBeInTheDocument()
  })
})
