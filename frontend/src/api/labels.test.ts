//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { track } from '../lib/analytics'
import { signInForTest } from '../test/render'
import { fail, failFields, json, mockServer, NO_CONTENT } from '../test/server'
import { createLabel, deleteLabel, getLabel, listLabels, updateLabel, useLabels } from './labels'
import { labelFixture, renderApiHook } from './testing'

vi.mock('../lib/analytics', () => ({ identify: vi.fn(), resetAnalytics: vi.fn(), track: vi.fn() }))

beforeEach(() => {
  vi.mocked(track).mockClear()
  signInForTest()
})

describe('listLabels', () => {
  it('gets every label with its count', async () => {
    const server = mockServer({ 'GET /api/v3/1/labels': json([labelFixture({ count: 12 }), labelFixture({ id: 5, name: 'Travel', count: 0 })]) })
    expect(await listLabels()).toEqual([labelFixture({ count: 12 }), labelFixture({ id: 5, name: 'Travel', count: 0 })])
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].query).toEqual({ page: '1' })
  })

  it('reads an empty answer as no labels', async () => {
    mockServer({ 'GET /api/v3/1/labels': json(null) })
    expect(await listLabels()).toEqual([])
  })

  it('throws what the server said', async () => {
    mockServer({ 'GET /api/v3/1/labels': fail('Something went wrong.', 500) })
    await expect(listLabels()).rejects.toMatchObject({ status: 500, message: 'Something went wrong.' })
  })
})

describe('getLabel', () => {
  it('gets one label', async () => {
    mockServer({ 'GET /api/v3/1/labels/4': json(labelFixture()) })
    expect(await getLabel(4)).toEqual(labelFixture())
  })
})

describe('createLabel', () => {
  it('posts the trimmed name and records it', async () => {
    const server = mockServer({ 'POST /api/v3/1/labels': { status: 201, body: labelFixture({ id: 8, name: 'Q4' }) } })
    expect(await createLabel(' Q4 ')).toEqual(labelFixture({ id: 8, name: 'Q4' }))
    expect(server.requests[0].body).toEqual({ name: 'Q4' })
    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenCalledWith('label-create')
  })

  it('throws a name already in use under the name field and records nothing', async () => {
    mockServer({ 'POST /api/v3/1/labels': failFields({ name: 'Label name is already in use.' }) })
    await expect(createLabel('Shop')).rejects.toMatchObject({ status: 400, fields: { name: 'Label name is already in use.' } })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('updateLabel', () => {
  it('puts the new name and records it', async () => {
    const server = mockServer({ 'PUT /api/v3/1/labels/4': json(labelFixture({ name: 'Workshop' })) })
    expect((await updateLabel(4, 'Workshop ')).name).toBe('Workshop')
    expect(server.requests[0].body).toEqual({ name: 'Workshop' })
    expect(track).toHaveBeenCalledWith('label-update')
  })

  it('throws what the server said and records nothing', async () => {
    mockServer({ 'PUT /api/v3/1/labels/4': failFields({ name: 'The name field is required.' }) })
    await expect(updateLabel(4, '')).rejects.toMatchObject({ message: 'The name field is required.' })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('deleteLabel', () => {
  it('deletes the label and records it', async () => {
    const server = mockServer({ 'DELETE /api/v3/1/labels/4': NO_CONTENT })
    await expect(deleteLabel(4)).resolves.toBeUndefined()
    expect(server.requests).toHaveLength(1)
    expect(track).toHaveBeenCalledWith('label-delete')
  })

  it('throws what the server said and records nothing', async () => {
    mockServer({ 'DELETE /api/v3/1/labels/4': fail('Label not found.', 404) })
    await expect(deleteLabel(4)).rejects.toMatchObject({ status: 404 })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('useLabels', () => {
  it('loads the labels under a "labels" key', async () => {
    mockServer({ 'GET /api/v3/1/labels': json([labelFixture()]) })
    const { result, client } = renderApiHook(() => useLabels())
    await waitFor(() => expect(result.current.data).toEqual([labelFixture()]))
    expect(client.getQueryData(['account', 1, 'labels', 'list'])).toBeDefined()
  })
})
