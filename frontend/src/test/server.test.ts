//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { fail, failFields, json, mockServer, NO_CONTENT, page } from './server'

describe('the ready-made answers', () => {
  it('json answers 200 with the body and any headers', () => {
    expect(json({ id: 1 })).toEqual({ status: 200, body: { id: 1 }, headers: {} })
    expect(json([], { 'X-Last-Page': 'true' })).toEqual({ status: 200, body: [], headers: { 'X-Last-Page': 'true' } })
  })

  it('page answers a whole short list as the last page', () => {
    expect(page([{ id: 1 }, { id: 2 }])).toEqual({ status: 200, body: [{ id: 1 }, { id: 2 }], headers: { 'X-Last-Page': 'true', 'X-No-Limit-Count': '2', 'X-Limit': '25', 'X-Offset': '0' } })
  })

  it('page answers a page from the middle of a long list', () => {
    expect(page([{ id: 26 }], { lastPage: false, total: 80, limit: 25, offset: 25 }).headers).toEqual({ 'X-Last-Page': 'false', 'X-No-Limit-Count': '80', 'X-Limit': '25', 'X-Offset': '25' })
  })

  it('fail answers one message, with 400 unless told otherwise', () => {
    expect(fail('Entry not found.')).toEqual({ status: 400, body: { error: 'Entry not found.' } })
    expect(fail('Broken.', 500).status).toBe(500)
  })

  it('failFields answers a message for each field', () => {
    expect(failFields({ name: 'The name field is required.' })).toEqual({ status: 400, body: { errors: { name: 'The name field is required.' } } })
    expect(failFields({ system: 'Authorization Failed' }, 401).status).toBe(401)
  })

  it('NO_CONTENT answers 204', () => {
    expect(NO_CONTENT).toEqual({ status: 204 })
  })
})

describe('mockServer', () => {
  it('answers a described endpoint with its JSON, status and headers', async () => {
    mockServer({ 'GET /api/v3/1/ledger': page([{ id: 1 }], { total: 40, lastPage: false }) })
    const response = await fetch('/api/v3/1/ledger')
    expect(response.status).toBe(200)
    expect(response.headers.get('X-No-Limit-Count')).toBe('40')
    expect(response.headers.get('X-Last-Page')).toBe('false')
    expect(await response.json()).toEqual([{ id: 1 }])
  })

  it('answers a refusal with its status and body', async () => {
    mockServer({ 'POST /api/v3/1/contacts': failFields({ name: 'The name field is required.' }) })
    const response = await fetch('/api/v3/1/contacts', { method: 'POST', body: '{}' })
    expect(response.ok).toBe(false)
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ errors: { name: 'The name field is required.' } })
  })

  it('answers 204 with no body, even when one is given', async () => {
    mockServer({ 'DELETE /api/v3/1/ledger/5': NO_CONTENT, 'DELETE /api/v3/1/ledger/6': { status: 204, body: { ignored: true } } })
    for (const id of [5, 6]) {
      const response = await fetch(`/api/v3/1/ledger/${id}`, { method: 'DELETE' })
      expect(response.status).toBe(204)
      expect(await response.text()).toBe('')
    }
  })

  it('answers 200 for a reply that names no status', async () => {
    mockServer({ 'GET /api/v3/1/labels': { body: [] } })
    const response = await fetch('/api/v3/1/labels')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([])
  })

  it('answers with nothing for a reply that has no body', async () => {
    mockServer({ 'POST /api/v3/1/done': { status: 200 } })
    const response = await fetch('/api/v3/1/done', { method: 'POST' })
    expect(await response.text()).toBe('')
  })

  it('answers a file as its bytes, with the kind of file it is', async () => {
    mockServer({ 'GET /api/v3/1/reports/pdf': { body: new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }) } })
    const response = await fetch('/api/v3/1/reports/pdf')
    expect(response.headers.get('Content-Type')).toBe('application/pdf')
    expect(await response.text()).toBe('%PDF-1.4 test')
  })

  it('lets a file reply set its own headers', async () => {
    mockServer({ 'GET /file': { body: new Blob(['a,b']), headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="ledger.csv"' } } })
    const response = await fetch('/file')
    expect(response.headers.get('Content-Type')).toBe('text/csv')
    expect(response.headers.get('Content-Disposition')).toBe('attachment; filename="ledger.csv"')
    expect(await response.text()).toBe('a,b')
  })

  it('fails loudly on a request to anything that was not described', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger': json([]) })
    await expect(fetch('/api/v3/1/contacts')).rejects.toThrow('No pretend endpoint for GET /api/v3/1/contacts')
    await expect(fetch('/api/v3/1/ledger', { method: 'POST' })).rejects.toThrow('No pretend endpoint for POST /api/v3/1/ledger')
    // The request is still on record, so a test can see what the screen tried.
    expect(server.requests.map((request) => `${request.method} ${request.path}`)).toEqual(['GET /api/v3/1/contacts', 'POST /api/v3/1/ledger'])
  })

  it('records the method, path, query, body and headers of every request, oldest first', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger': json([]), 'PUT /api/v3/1/ledger/5': json({ id: 5 }) })
    await fetch('/api/v3/1/ledger?type=income&search=flour%20mill', { headers: { Authorization: 'Bearer test-token' } })
    await fetch('/api/v3/1/ledger/5', { method: 'put', body: JSON.stringify({ amount: 12.5 }), headers: { 'Content-Type': 'application/json' } })
    expect(server.requests).toEqual([
      { method: 'GET', path: '/api/v3/1/ledger', query: { type: 'income', search: 'flour mill' }, body: undefined, headers: { Authorization: 'Bearer test-token' } },
      { method: 'PUT', path: '/api/v3/1/ledger/5', query: {}, body: { amount: 12.5 }, headers: { 'Content-Type': 'application/json' } },
    ])
  })

  it('reads a full address the same as a path', async () => {
    const server = mockServer({ 'GET /oauth/me': json({ id: 7 }) })
    await fetch('https://api.example.test/oauth/me?x=1')
    await fetch(new URL('https://api.example.test/oauth/me'))
    expect(server.calls('GET /oauth/me')).toHaveLength(2)
    expect(server.requests[0].query).toEqual({ x: '1' })
  })

  it('gives a body that is not JSON as the text it was', async () => {
    const server = mockServer({ 'POST /oauth/token': json({}) })
    await fetch('/oauth/token', { method: 'POST', body: 'grant_type=password&username=jane' })
    expect(server.requests[0].body).toBe('grant_type=password&username=jane')
  })

  it('gives a form upload as the form itself', async () => {
    const server = mockServer({ 'POST /api/v3/1/files': json({ id: 3 }) })
    const form = new FormData()
    form.append('file', new Blob(['receipt']), 'receipt.jpg')
    await fetch('/api/v3/1/files', { method: 'POST', body: form })
    expect(server.requests[0].body).toBe(form)
  })

  it('counts the calls to one endpoint', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger': json([]), 'GET /api/v3/1/labels': json([]) })
    await fetch('/api/v3/1/ledger')
    await fetch('/api/v3/1/labels')
    await fetch('/api/v3/1/ledger?offset=25')
    expect(server.calls('GET /api/v3/1/ledger').map((request) => request.query)).toEqual([{}, { offset: '25' }])
    expect(server.calls('GET /api/v3/1/labels')).toHaveLength(1)
    expect(server.calls('POST /api/v3/1/ledger')).toEqual([])
  })

  it('lets an endpoint answer from the request, now or later', async () => {
    mockServer({
      'GET /api/v3/1/ledger': (request) => json([{ type: request.query.type }]),
      'POST /api/v3/1/ledger': async (request) => ({ status: 201, body: { id: 9, ...(request.body as object) } }),
    })
    expect(await (await fetch('/api/v3/1/ledger?type=expense')).json()).toEqual([{ type: 'expense' }])
    const made = await fetch('/api/v3/1/ledger', { method: 'POST', body: JSON.stringify({ amount: 3 }) })
    expect(made.status).toBe(201)
    expect(await made.json()).toEqual({ id: 9, amount: 3 })
  })

  it('adds and replaces endpoints after the start', async () => {
    const server = mockServer({ 'GET /api/v3/1/ledger': fail('Broken.', 500) })
    expect((await fetch('/api/v3/1/ledger')).status).toBe(500)
    server.on({ 'GET /api/v3/1/ledger': json([{ id: 1 }]), 'GET /api/v3/1/labels': json([]) })
    expect(await (await fetch('/api/v3/1/ledger')).json()).toEqual([{ id: 1 }])
    expect((await fetch('/api/v3/1/labels')).status).toBe(200)
  })

  it('knows no endpoints when it is given none', async () => {
    const server = mockServer()
    await expect(fetch('/api/v3/1/ledger')).rejects.toThrow('No pretend endpoint')
    expect(server.requests).toHaveLength(1)
  })

  it('tells endpoints apart by their exact path', async () => {
    mockServer({ 'GET /api/v3/1/ledger': json([]) })
    await expect(fetch('/api/v3/1/ledger/5')).rejects.toThrow('No pretend endpoint for GET /api/v3/1/ledger/5')
    await expect(fetch('/api/v3/2/ledger')).rejects.toThrow('No pretend endpoint for GET /api/v3/2/ledger')
  })
})

describe('a test that describes no server', () => {
  it('fails on any request and never reaches the network', async () => {
    await expect(fetch('/api/v3/1/ledger')).rejects.toThrow('Unexpected request in a test: /api/v3/1/ledger')
  })
})
