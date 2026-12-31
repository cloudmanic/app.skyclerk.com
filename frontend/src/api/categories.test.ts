//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { track } from '../lib/analytics'
import { signInForTest } from '../test/render'
import { fail, failFields, json, mockServer, NO_CONTENT, page } from '../test/server'
import { createCategory, deleteCategory, getCategory, listCategories, updateCategory, useCategories } from './categories'
import { renderApiHook } from './testing'

vi.mock('../lib/analytics', () => ({ identify: vi.fn(), resetAnalytics: vi.fn(), track: vi.fn() }))

beforeEach(() => {
  vi.mocked(track).mockClear()
  signInForTest()
})

describe('listCategories', () => {
  it('gets every category, with the kinds as the words the server lists them by', async () => {
    const server = mockServer({
      'GET /api/v3/1/categories': json([
        { id: 9, account_id: 1, name: 'Supplies', type: 'expense', count: 31 },
        { id: 21, account_id: 1, name: 'Sales', type: 'income', count: 4 },
      ]),
    })
    expect(await listCategories()).toEqual([
      { id: 9, account_id: 1, name: 'Supplies', type: 'expense', count: 31 },
      { id: 21, account_id: 1, name: 'Sales', type: 'income', count: 4 },
    ])
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].query).toEqual({ page: '1' })
  })

  it('asks for one kind by its word', async () => {
    const server = mockServer({ 'GET /api/v3/1/categories': json([]) })
    await listCategories('income')
    expect(server.requests[0].query).toEqual({ type: 'income', page: '1' })
  })

  it('reads on when the server sends the list in pages', async () => {
    const server = mockServer({
      'GET /api/v3/1/categories': (request) => (request.query.page === '1' ? page([{ id: 1, name: 'A', type: 'expense' }], { lastPage: false, limit: 1 }) : page([{ id: 2, name: 'B', type: 'expense' }], { lastPage: true, limit: 1 })),
    })
    expect((await listCategories()).map((category) => category.id)).toEqual([1, 2])
    expect(server.requests).toHaveLength(2)
  })

  it('reads an empty answer as no categories', async () => {
    mockServer({ 'GET /api/v3/1/categories': json(null) })
    expect(await listCategories()).toEqual([])
  })

  it('throws what the server said', async () => {
    mockServer({ 'GET /api/v3/1/categories': fail('Something went wrong.', 500) })
    await expect(listCategories()).rejects.toMatchObject({ status: 500 })
  })
})

describe('getCategory', () => {
  it('gets one category with its kind as a word', async () => {
    mockServer({ 'GET /api/v3/1/categories/9': json({ id: 9, account_id: 1, name: 'Supplies', type: '1', count: 0 }) })
    expect(await getCategory(9)).toEqual({ id: 9, account_id: 1, name: 'Supplies', type: 'expense', count: 0 })
  })
})

describe('createCategory', () => {
  it.each([
    ['expense', '1'],
    ['income', '2'],
    ['1', '1'],
    ['2', '2'],
  ] as const)('posts the kind %s as the number %s', async (type, code) => {
    const server = mockServer({ 'POST /api/v3/1/categories': { status: 201, body: { id: 30, account_id: 1, name: 'Tips', type: code, count: 0 } } })
    const category = await createCategory({ name: ' Tips ', type })
    expect(server.requests[0].body).toEqual({ name: 'Tips', type: code })
    expect(category).toEqual({ id: 30, account_id: 1, name: 'Tips', type: code === '1' ? 'expense' : 'income', count: 0 })
  })

  it('records the new category', async () => {
    mockServer({ 'POST /api/v3/1/categories': { status: 201, body: { id: 30, name: 'Tips', type: '2' } } })
    await createCategory({ name: 'Tips', type: 'income' })
    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenCalledWith('category-create')
  })

  it('throws a name already in use under the name field and records nothing', async () => {
    mockServer({ 'POST /api/v3/1/categories': failFields({ name: 'Category name is already in use.' }) })
    await expect(createCategory({ name: 'Supplies', type: 'expense' })).rejects.toMatchObject({ status: 400, fields: { name: 'Category name is already in use.' } })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('updateCategory', () => {
  it('puts both the name and the kind, which the server needs on every save', async () => {
    const server = mockServer({ 'PUT /api/v3/1/categories/9': json({ id: 9, account_id: 1, name: 'Shop supplies', type: '1', count: 0 }) })
    const category = await updateCategory(9, { name: 'Shop supplies ', type: 'expense' })
    expect(server.requests[0].body).toEqual({ name: 'Shop supplies', type: '1' })
    expect(category.type).toBe('expense')
    expect(track).toHaveBeenCalledWith('category-update')
  })

  it('throws what the server said and records nothing', async () => {
    mockServer({ 'PUT /api/v3/1/categories/9': failFields({ type: 'Category type must be 1 or 2.' }) })
    await expect(updateCategory(9, { name: 'Supplies', type: 'expense' })).rejects.toMatchObject({ fields: { type: 'Category type must be 1 or 2.' } })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('deleteCategory', () => {
  it('deletes the category and records it', async () => {
    const server = mockServer({ 'DELETE /api/v3/1/categories/9': NO_CONTENT })
    await expect(deleteCategory(9)).resolves.toBeUndefined()
    expect(server.requests).toHaveLength(1)
    expect(track).toHaveBeenCalledWith('category-delete')
  })

  it('throws the server\'s reason when entries still use the category', async () => {
    mockServer({ 'DELETE /api/v3/1/categories/9': fail('Can not delete category. It is in use by one or more ledger entries.') })
    await expect(deleteCategory(9)).rejects.toMatchObject({ message: 'Can not delete category. It is in use by one or more ledger entries.' })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('useCategories', () => {
  it('loads every category under a "categories" key', async () => {
    mockServer({ 'GET /api/v3/1/categories': json([{ id: 9, name: 'Supplies', type: 'expense' }]) })
    const { result, client } = renderApiHook(() => useCategories())
    await waitFor(() => expect(result.current.data).toHaveLength(1))
    expect(client.getQueryData(['account', 1, 'categories', 'list', 'all'])).toBeDefined()
  })

  it('loads one kind under its own key', async () => {
    const server = mockServer({ 'GET /api/v3/1/categories': json([{ id: 21, name: 'Sales', type: 'income' }]) })
    const { result, client } = renderApiHook(() => useCategories('income'))
    await waitFor(() => expect(result.current.data?.[0].type).toBe('income'))
    expect(server.requests[0].query.type).toBe('income')
    expect(client.getQueryData(['account', 1, 'categories', 'list', 'income'])).toBeDefined()
  })
})
