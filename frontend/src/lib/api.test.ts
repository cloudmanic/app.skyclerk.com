//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { afterEach, describe, expect, it, vi } from 'vitest'
import { signInForTest } from '../test/render'
import { fail, failFields, json, mockServer, NO_CONTENT, page } from '../test/server'
import { api, ApiError, apiUrl, errorMessage, fieldError, GENERIC_ERROR, OFFLINE_ERROR, saveBlob, toApiError } from './api'
import { config } from './config'
import { setAccountId, signIn } from './session'

/** Makes the server answer every request with one fixed raw response, for bodies that are not JSON. */
function answerRaw(body: string | null, init: ResponseInit) {
  const fetchMock = vi.fn(async () => new Response(body, init))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

/** Returns the error a request failed with, and fails the test when it did not fail. */
async function failureOf(request: Promise<unknown>): Promise<unknown> {
  try {
    await request
  } catch (error) {
    return error
  }
  throw new Error('The request was expected to fail, and it did not.')
}

const apiBase = config.apiBase

afterEach(() => {
  config.apiBase = apiBase
})

describe('ApiError', () => {
  it('carries the status, a message to show and the messages for each field', () => {
    const error = new ApiError(400, 'Nope.', { name: 'Too long.' })
    expect(error).toBeInstanceOf(Error)
    expect(error.name).toBe('ApiError')
    expect(error.status).toBe(400)
    expect(error.message).toBe('Nope.')
    expect(error.fields).toEqual({ name: 'Too long.' })
  })

  it('carries the reason and the facts behind it, and neither unless they are given', () => {
    const error = new ApiError(409, 'In use.', {}, { code: 'in_use', details: { projects: 2 } })
    expect(error).toMatchObject({ code: 'in_use', details: { projects: 2 } })
    expect(new ApiError(400, 'Nope.')).toMatchObject({ code: '', details: {} })
  })

  it('has no field messages unless some are given', () => {
    expect(new ApiError(500, 'Broken.').fields).toEqual({})
  })
})

describe('errorMessage', () => {
  it('shows what the server said', () => {
    expect(errorMessage(new ApiError(400, 'Ledger entry not found.'))).toBe('Ledger entry not found.')
  })

  it('shows a plain sentence for anything that is not the server talking', () => {
    expect(errorMessage(new TypeError('x is not a function'))).toBe(GENERIC_ERROR)
    expect(errorMessage('oops')).toBe(GENERIC_ERROR)
    expect(errorMessage(null)).toBe(GENERIC_ERROR)
    expect(errorMessage(new ApiError(500, ''))).toBe(GENERIC_ERROR)
  })

  it('uses the fallback a screen gives it', () => {
    expect(errorMessage(new Error('boom'), 'Could not save the entry.')).toBe('Could not save the entry.')
    expect(errorMessage(new ApiError(400, 'Name is taken.'), 'Could not save the entry.')).toBe('Name is taken.')
  })
})

describe('fieldError', () => {
  const error = new ApiError(400, 'First.', { name: 'The name field is required.', date: 'The date field is required.' })

  it('gives the message for a field', () => {
    expect(fieldError(error, 'name')).toBe('The name field is required.')
  })

  it('gives the first match when a field goes by several names', () => {
    expect(fieldError(error, 'contact', 'date', 'name')).toBe('The date field is required.')
  })

  it('gives nothing for a field that passed, or for an error that is not from the server', () => {
    expect(fieldError(error, 'amount')).toBeNull()
    expect(fieldError(new Error('boom'), 'name')).toBeNull()
    expect(fieldError(null, 'name')).toBeNull()
  })
})

describe('apiUrl', () => {
  it('puts the open business in the address', () => {
    signInForTest()
    expect(apiUrl('/ledger')).toBe('/api/v3/1/ledger')
    setAccountId(42)
    expect(apiUrl('/ledger/7')).toBe('/api/v3/42/ledger/7')
  })

  it('leaves the business out of an address from the top of the server', () => {
    expect(apiUrl('/oauth/token', { scope: 'root' })).toBe('/oauth/token')
  })

  it('gives a public address from the top of the server too, whether or not a business is open', () => {
    expect(apiUrl('/public/invoices/abc', { scope: 'public' })).toBe('/public/invoices/abc')
    signInForTest()
    config.apiBase = 'https://api.example.test'
    expect(apiUrl('/public/invoices/abc', { scope: 'public', query: { page: 2 } })).toBe('https://api.example.test/public/invoices/abc?page=2')
  })

  it('refuses an address of a business when none is open', () => {
    signInForTest(null)
    const error = (() => {
      try {
        return apiUrl('/ledger')
      } catch (thrown) {
        return thrown
      }
    })()
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 401, message: 'Please sign in again.' })
  })

  it('writes the query and leaves out the empty values', () => {
    signInForTest()
    const url = apiUrl('/ledger', { query: { page: 2, type: 'income', search: '', year: undefined, label: null, zero: 0, flag: false } })
    expect(url).toBe('/api/v3/1/ledger?page=2&type=income&zero=0&flag=false')
  })

  it('escapes what goes in the query', () => {
    signInForTest()
    expect(apiUrl('/contacts', { query: { search: 'Tom & Jerry?' } })).toBe('/api/v3/1/contacts?search=Tom+%26+Jerry%3F')
  })

  it('adds no question mark when every value is empty', () => {
    signInForTest()
    expect(apiUrl('/ledger', { query: { search: '', year: undefined } })).toBe('/api/v3/1/ledger')
  })

  it('starts with the address of the API when one is set', () => {
    signInForTest()
    config.apiBase = 'https://api.example.test'
    expect(apiUrl('/ledger', { query: { page: 1 } })).toBe('https://api.example.test/api/v3/1/ledger?page=1')
    expect(apiUrl('/oauth/me', { scope: 'root' })).toBe('https://api.example.test/oauth/me')
  })
})

describe('toApiError', () => {
  it('reads a single message', () => {
    const error = toApiError(400, { error: 'Ledger entry not found.' })
    expect(error).toMatchObject({ status: 400, message: 'Ledger entry not found.', fields: {} })
  })

  it('reads a message for each field and shows the first one', () => {
    const error = toApiError(400, { errors: { category: 'Category name is required.', date: 'The date field is required.' } })
    expect(error.fields).toEqual({ category: 'Category name is required.', date: 'The date field is required.' })
    expect(error.message).toBe('Category name is required.')
  })

  it('reads a refused sign-in, which comes as a field named system', () => {
    const error = toApiError(401, { errors: { system: 'Authorization Failed (#002)' } })
    expect(error).toMatchObject({ status: 401, message: 'Authorization Failed (#002)' })
  })

  it('prefers the single message and keeps the fields when both are sent', () => {
    const error = toApiError(400, { error: 'Please fix the form.', errors: { name: 'The name field is required.' } })
    expect(error.message).toBe('Please fix the form.')
    expect(error.fields).toEqual({ name: 'The name field is required.' })
  })

  it('keeps the reason and the facts a screen acts on', () => {
    const body = { error: 'Archive its projects first.', code: 'active_projects', details: { projects: [{ id: 3, name: 'Brand guide' }] } }
    expect(toApiError(409, body)).toMatchObject({ status: 409, message: 'Archive its projects first.', code: 'active_projects', details: { projects: [{ id: 3, name: 'Brand guide' }] } })
  })

  it.each([{ error: 'x' }, { error: 'x', code: 7, details: 'none' }, { error: 'x', code: null, details: null }])('has an empty reason for %j', (body) => {
    expect(toApiError(400, body)).toMatchObject({ message: 'x', code: '', details: {} })
  })

  it('reads the message of an answer that has other keys beside it', () => {
    expect(toApiError(400, { status: 'error', error: 'Sorry, we could not find your session.' }).message).toBe('Sorry, we could not find your session.')
    expect(toApiError(400, { code: 'turnstile_failed', error: 'Please complete the security check and try again.' }).message).toBe('Please complete the security check and try again.')
  })

  it.each([null, undefined, '', 'Internal Server Error', 42, [], {}, { error: '' }, { error: 500 }, { error: { message: 'nested' } }, { errors: {} }, { errors: 'bad' }, { errors: null }, { errors: { name: '' } }])(
    'falls back to a plain sentence for the body %j',
    (body) => {
      const error = toApiError(500, body)
      expect(error).toBeInstanceOf(ApiError)
      expect(error.status).toBe(500)
      expect(error.message).toBe(GENERIC_ERROR)
      expect(error.fields).toEqual({})
    },
  )

  it('does not show the parts of an error object the server passed through', () => {
    // A non-numeric `limit` answers with the server's own error object under `errors`.
    const error = toApiError(400, { errors: { Func: 'Atoi', Num: 'abc', Err: {} } })
    expect(error.message).toBe(GENERIC_ERROR)
    expect(error.fields).toEqual({})
  })
})

describe('api.get', () => {
  it('asks the open business and gives back the data', async () => {
    signInForTest()
    const server = mockServer({ 'GET /api/v3/1/ledger/5': json({ id: 5, amount: 12.5 }) })
    await expect(api.get('/ledger/5')).resolves.toEqual({ id: 5, amount: 12.5 })
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0].method).toBe('GET')
  })

  it('sends the sign-in and asks for JSON', async () => {
    signInForTest()
    const server = mockServer({ 'GET /api/v3/1/ledger': json([]) })
    await api.get('/ledger')
    expect(server.requests[0].headers).toEqual({ Accept: 'application/json', Authorization: 'Bearer test-token' })
  })

  it('sends no sign-in when nobody is signed in', async () => {
    const server = mockServer({ 'GET /registration-config': json({ site_key: 'k' }) })
    await api.get('/registration-config', { scope: 'root' })
    expect(server.requests[0].headers).not.toHaveProperty('Authorization')
  })

  it.each([true, false])('leaves the sign-in out of a public call, signed in: %s', async (signedIn) => {
    if (signedIn) signInForTest()
    const server = mockServer({ 'GET /public/invoices/abc': json({ number: 'HS-0042' }) })
    await expect(api.get('/public/invoices/abc', { scope: 'public' })).resolves.toEqual({ number: 'HS-0042' })
    expect(server.requests[0].headers).toEqual({ Accept: 'application/json' })
  })

  it('sends the query', async () => {
    signInForTest()
    const server = mockServer({ 'GET /api/v3/1/ledger': json([]) })
    await api.get('/ledger', { query: { page: 3, search: 'acme', type: '' } })
    expect(server.requests[0].query).toEqual({ page: '3', search: 'acme' })
  })

  it('reads an answer with nothing in it as null', async () => {
    signInForTest()
    mockServer({ 'GET /api/v3/1/empty': NO_CONTENT })
    await expect(api.get('/empty')).resolves.toBeNull()
    answerRaw('', { status: 200 })
    await expect(api.get('/empty')).resolves.toBeNull()
  })

  it('fails with the server\'s message when it says no', async () => {
    signInForTest()
    mockServer({ 'GET /api/v3/1/ledger/5': fail('Ledger entry not found.') })
    const error = await failureOf(api.get('/ledger/5'))
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 400, message: 'Ledger entry not found.' })
  })

  it('fails with a message for each field when a form did not pass', async () => {
    signInForTest()
    mockServer({ 'GET /api/v3/1/ledger': failFields({ date: 'The date field is required.' }) })
    const error = await failureOf(api.get('/ledger'))
    expect(fieldError(error, 'date')).toBe('The date field is required.')
    expect(errorMessage(error)).toBe('The date field is required.')
  })

  it('keeps the status of a refused sign-in', async () => {
    signInForTest()
    mockServer({ 'GET /oauth/me': failFields({ system: 'Authorization Failed (#002)' }, 401) })
    expect(await failureOf(api.get('/oauth/me', { scope: 'root' }))).toMatchObject({ status: 401 })
  })

  it('fails with a plain sentence when a failure has no body', async () => {
    signInForTest()
    answerRaw(null, { status: 500 })
    expect(await failureOf(api.get('/ledger'))).toMatchObject({ name: 'ApiError', status: 500, message: GENERIC_ERROR })
  })

  it('fails with a plain sentence when a failure is a web page', async () => {
    signInForTest()
    answerRaw('<html><body><h1>502 Bad Gateway</h1></body></html>', { status: 502, headers: { 'Content-Type': 'text/html' } })
    expect(await failureOf(api.get('/ledger'))).toMatchObject({ name: 'ApiError', status: 502, message: GENERIC_ERROR })
  })

  it('fails with a plain sentence when a failure holds two answers back to back', async () => {
    signInForTest()
    answerRaw('{"errors":{"ledger_id":"Ledger entry not found."}}{"id":9}', { status: 400 })
    expect(await failureOf(api.get('/ledger'))).toMatchObject({ name: 'ApiError', status: 400, message: GENERIC_ERROR })
  })

  it('fails when the server answers "fine" with a web page, as it does for an address it does not know', async () => {
    signInForTest()
    answerRaw('<!doctype html><html><body><div id="root"></div></body></html>', { status: 200, headers: { 'Content-Type': 'text/html' } })
    const error = await failureOf(api.get('/no-such-endpoint'))
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 200, message: GENERIC_ERROR })
  })

  it('says the server could not be reached when the request never arrives', async () => {
    signInForTest()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    const error = await failureOf(api.get('/ledger'))
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 0, message: OFFLINE_ERROR })
  })

  it('lets a cancelled request end as cancelled, not as a failure to show', async () => {
    signInForTest()
    const controller = new AbortController()
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')))
        }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const request = failureOf(api.get('/ledger', { signal: controller.signal }))
    controller.abort()
    const error = await request
    expect(error).not.toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ name: 'AbortError' })
    expect(fetchMock.mock.calls[0][1]?.signal).toBe(controller.signal)
  })

  it('does not call the server for a business when none is open', async () => {
    signIn({ token: 'tok', userId: 7 })
    const server = mockServer()
    expect(await failureOf(api.get('/ledger'))).toMatchObject({ name: 'ApiError', status: 401, message: 'Please sign in again.' })
    expect(server.requests).toHaveLength(0)
  })
})

describe('api.page', () => {
  it('reads the list and what the headers say about all of it', async () => {
    signInForTest()
    mockServer({ 'GET /api/v3/1/ledger': page([{ id: 1 }, { id: 2 }], { lastPage: false, total: 60, limit: 25, offset: 25 }) })
    await expect(api.page('/ledger', { query: { page: 2 } })).resolves.toEqual({ items: [{ id: 1 }, { id: 2 }], lastPage: false, total: 60, limit: 25, offset: 25 })
  })

  it('knows the last page', async () => {
    signInForTest()
    mockServer({ 'GET /api/v3/1/ledger': page([{ id: 1 }], { lastPage: true, total: 26, offset: 25 }) })
    expect(await api.page('/ledger')).toMatchObject({ lastPage: true, total: 26, offset: 25 })
  })

  it('treats a list without paging headers as complete', async () => {
    signInForTest()
    mockServer({ 'GET /api/v3/1/labels': json([{ id: 1 }, { id: 2 }, { id: 3 }]) })
    await expect(api.page('/labels')).resolves.toEqual({ items: [{ id: 1 }, { id: 2 }, { id: 3 }], lastPage: true, total: 3, limit: 0, offset: 0 })
  })

  it('reads an empty or missing body as an empty list', async () => {
    signInForTest()
    mockServer({ 'GET /api/v3/1/ledger': json(null), 'GET /api/v3/1/contacts': NO_CONTENT })
    expect(await api.page('/ledger')).toMatchObject({ items: [], total: 0, lastPage: true })
    expect(await api.page('/contacts')).toMatchObject({ items: [], total: 0, lastPage: true })
    answerRaw('', { status: 200 })
    expect(await api.page('/ledger')).toMatchObject({ items: [], total: 0, lastPage: true })
  })

  it('counts the items itself when a header is not a number', async () => {
    signInForTest()
    mockServer({ 'GET /api/v3/1/ledger': json([{ id: 1 }], { 'X-No-Limit-Count': 'many', 'X-Limit': 'x', 'X-Offset': '', 'X-Last-Page': 'true' }) })
    await expect(api.page('/ledger')).resolves.toEqual({ items: [{ id: 1 }], lastPage: true, total: 1, limit: 0, offset: 0 })
  })

  it('fails like any other request', async () => {
    signInForTest()
    mockServer({ 'GET /api/v3/1/ledger': fail('Error with category_id') })
    expect(await failureOf(api.page('/ledger'))).toMatchObject({ status: 400, message: 'Error with category_id' })
  })
})

describe('api.post, api.put and api.delete', () => {
  it('posts a body as JSON and gives back the answer', async () => {
    signInForTest()
    const server = mockServer({ 'POST /api/v3/1/labels': json({ id: 9, name: 'Workshop' }) })
    await expect(api.post('/labels', { name: 'Workshop' })).resolves.toEqual({ id: 9, name: 'Workshop' })
    const [request] = server.calls('POST /api/v3/1/labels')
    expect(request.body).toEqual({ name: 'Workshop' })
    expect(request.headers).toMatchObject({ 'Content-Type': 'application/json', Authorization: 'Bearer test-token' })
  })

  it('posts an empty object when no body is given', async () => {
    signInForTest()
    const server = mockServer({ 'POST /api/v3/1/account/clear': NO_CONTENT })
    await expect(api.post('/account/clear')).resolves.toBeNull()
    expect(server.requests[0].body).toEqual({})
  })

  it('sends a form upload as it is, and lets the browser name its type', async () => {
    signInForTest()
    const server = mockServer({ 'POST /api/v3/1/files': json({ id: 3 }) })
    const form = new FormData()
    form.append('file', new Blob(['receipt']), 'receipt.txt')
    await api.post('/files', form)
    expect(server.requests[0].body).toBe(form)
    expect(server.requests[0].headers).not.toHaveProperty('Content-Type')
  })

  it('posts to the top of the server for a sign-in', async () => {
    const server = mockServer({ 'POST /oauth/token': json({ access_token: 'tok' }) })
    await api.post('/oauth/token', { username: 'jane@example.com' }, { scope: 'root', query: { source: 'web' } })
    expect(server.requests[0]).toMatchObject({ path: '/oauth/token', query: { source: 'web' }, body: { username: 'jane@example.com' } })
  })

  it('leaves the sign-in out of a public call that changes something', async () => {
    signInForTest()
    const server = mockServer({ 'POST /public/invoices/abc/comments': NO_CONTENT })
    await api.post('/public/invoices/abc/comments', { text: 'Thanks' }, { scope: 'public' })
    expect(server.requests[0].body).toEqual({ text: 'Thanks' })
    expect(server.requests[0].headers).not.toHaveProperty('Authorization')
  })

  it('puts a body as JSON', async () => {
    signInForTest()
    const server = mockServer({ 'PUT /api/v3/1/labels/9': json({ id: 9, name: 'Shop' }) })
    await expect(api.put('/labels/9', { name: 'Shop' })).resolves.toEqual({ id: 9, name: 'Shop' })
    expect(server.requests[0]).toMatchObject({ method: 'PUT', body: { name: 'Shop' } })
    expect(server.requests[0].headers).toMatchObject({ 'Content-Type': 'application/json' })
  })

  it('puts an empty object when no body is given', async () => {
    signInForTest()
    const server = mockServer({ 'PUT /api/v3/1/account/subscription': json({ ok: true }) })
    await api.put('/account/subscription')
    expect(server.requests[0].body).toEqual({})
  })

  it('deletes, and reads "done" as null', async () => {
    signInForTest()
    const server = mockServer({ 'DELETE /api/v3/1/labels/9': NO_CONTENT })
    await expect(api.delete('/labels/9')).resolves.toBeNull()
    expect(server.requests[0].method).toBe('DELETE')
    expect(server.requests[0].body).toBeUndefined()
  })

  it('shows why a write was refused', async () => {
    signInForTest()
    mockServer({
      'POST /api/v3/1/labels': failFields({ name: 'Label name is already in use.' }),
      'PUT /api/v3/1/labels/9': fail('Label not found.'),
      'DELETE /api/v3/1/categories/2': fail('Can not delete category. It is in use by a ledger entry.'),
    })
    expect(fieldError(await failureOf(api.post('/labels', { name: 'Shop' })), 'name')).toBe('Label name is already in use.')
    expect(errorMessage(await failureOf(api.put('/labels/9', { name: 'Shop' })))).toBe('Label not found.')
    expect(errorMessage(await failureOf(api.delete('/categories/2')))).toBe('Can not delete category. It is in use by a ledger entry.')
  })
})

describe('api.blob', () => {
  it('gets a file with the sign-in in a header', async () => {
    signInForTest()
    const server = mockServer({ 'GET /api/v3/1/reports/income-statement/pdf': { body: new Blob(['%PDF-1.7'], { type: 'application/pdf' }) } })
    const file = await api.blob('/reports/income-statement/pdf', { query: { start: '2026-01-01' } })
    expect(file).toBeInstanceOf(Blob)
    expect(await file.text()).toBe('%PDF-1.7')
    expect(file.type).toBe('application/pdf')
    expect(server.requests[0].headers).toMatchObject({ Authorization: 'Bearer test-token' })
    expect(server.requests[0].query).toEqual({ start: '2026-01-01' })
  })

  it('gets a public file without the sign-in', async () => {
    signInForTest()
    const server = mockServer({ 'GET /public/invoices/abc/pdf': { body: new Blob(['%PDF-1.7'], { type: 'application/pdf' }) } })
    expect(await (await api.blob('/public/invoices/abc/pdf', { scope: 'public' })).text()).toBe('%PDF-1.7')
    expect(server.requests[0].headers).not.toHaveProperty('Authorization')
  })

  it('fails with the server\'s message when the file cannot be made', async () => {
    signInForTest()
    mockServer({ 'GET /api/v3/1/reports/income-statement/pdf': fail('The start date is not valid.') })
    expect(await failureOf(api.blob('/reports/income-statement/pdf'))).toMatchObject({ status: 400, message: 'The start date is not valid.' })
  })
})

describe('saveBlob', () => {
  it('hands the file to the browser under its name and tidies up after', () => {
    vi.useFakeTimers()
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:skyclerk-test')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    let clicked: { href: string; download: string; inDocument: boolean } | null = null
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked = { href: this.href, download: this.download, inDocument: document.body.contains(this) }
    })
    const file = new Blob(['a,b'], { type: 'text/csv' })

    saveBlob(file, 'ledger.csv')

    expect(create).toHaveBeenCalledWith(file)
    expect(clicked).toEqual({ href: 'blob:skyclerk-test', download: 'ledger.csv', inDocument: true })
    expect(document.querySelector('a[download]')).toBeNull()
    // The browser still needs the address to start the download.
    expect(revoke).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    expect(revoke).toHaveBeenCalledWith('blob:skyclerk-test')
  })
})
