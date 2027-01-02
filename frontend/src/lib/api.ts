//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { config } from './config'
import { getSession } from './session'

/** What to show when the server gives no reason of its own. */
export const GENERIC_ERROR = 'Something went wrong. Please try again.'

/** What to show when the server could not be reached at all. */
export const OFFLINE_ERROR = 'We could not reach Skyclerk. Check your connection and try again.'

/** What a refusal says beyond its message, for a screen that acts on it. */
interface Refusal {
  code?: string
  details?: Record<string, unknown>
}

/**
 * A request that failed. `message` is fit to show to the user. `fields` holds the server's message for each
 * field of a form that did not pass, keyed by the field's JSON name. `code` names the reason, such as `in_use`, and
 * `details` has the facts behind it. Both are empty for the older endpoints.
 */
export class ApiError extends Error {
  status: number
  fields: Record<string, string>
  code: string
  details: Record<string, unknown>

  /** Builds the error from the status and what the server said. Status 0 means the server was not reached. */
  constructor(status: number, message: string, fields: Record<string, string> = {}, { code = '', details = {} }: Refusal = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.fields = fields
    this.code = code
    this.details = details
  }
}

/**
 * Returns the message to show for anything a request threw.
 */
export function errorMessage(error: unknown, fallback: string = GENERIC_ERROR): string {
  if (error instanceof ApiError && error.message) return error.message
  return fallback
}

/**
 * Returns the server's message for one field of a form, or nothing when that field passed.
 */
export function fieldError(error: unknown, ...names: string[]): string | null {
  if (!(error instanceof ApiError)) return null
  for (const name of names) if (error.fields[name]) return error.fields[name]
  return null
}

/** A value that can go in a query string. Empty values are left out. */
export type QueryValue = string | number | boolean | null | undefined

interface RequestOptions {
  query?: Record<string, QueryValue>
  /** Sent as JSON, or as a form when it is a `FormData`. */
  body?: unknown
  /**
   * `account` (the default) is under `/api/v3/{accountId}`; `root` is from the top of the server, as sign-in is.
   * `public` is from the top too and leaves the sign-in out, so a page opened with a link is the same for everyone.
   */
  scope?: 'account' | 'root' | 'public'
  signal?: AbortSignal
}

/** A page of a list, with what the server's headers say about the whole list. */
export interface Page<Item> {
  items: Item[]
  /** True when no page comes after this one. */
  lastPage: boolean
  /** How many items the whole list has. */
  total: number
  limit: number
  offset: number
}

/**
 * Builds the full address of an endpoint. Throws when the endpoint belongs to a business and none is open,
 * because the request would go to a wrong address.
 */
export function apiUrl(path: string, { query, scope = 'account' }: Pick<RequestOptions, 'query' | 'scope'> = {}): string {
  let url = config.apiBase
  if (scope === 'account') {
    const { accountId } = getSession()
    if (!accountId) throw new ApiError(401, 'Please sign in again.')
    url += `/api/v3/${accountId}`
  }
  url += path
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value))
  }
  const search = params.toString()
  return search ? `${url}?${search}` : url
}

/**
 * Turns the body of a failed response into an `ApiError`. The server answers with `{"error": "..."}` for one
 * message and `{"errors": {"field": "..."}}` for a form that did not pass. A `code` and `details` can come with both.
 */
export function toApiError(status: number, body: unknown): ApiError {
  const data = (body && typeof body === 'object' ? body : {}) as { error?: unknown; errors?: unknown; code?: unknown; details?: unknown }
  const fields: Record<string, string> = {}
  if (data.errors && typeof data.errors === 'object') {
    const entries = Object.entries(data.errors as Record<string, unknown>)
    // A few refusals carry the server's own error object here. Its parts are not messages for a person.
    if (entries.every(([, value]) => typeof value === 'string')) {
      for (const [key, value] of entries) if (value) fields[key] = value as string
    }
  }
  const message = typeof data.error === 'string' && data.error ? data.error : (Object.values(fields)[0] ?? GENERIC_ERROR)
  const code = typeof data.code === 'string' ? data.code : ''
  const details = data.details && typeof data.details === 'object' ? (data.details as Record<string, unknown>) : {}
  return new ApiError(status, message, fields, { code, details })
}

/**
 * Sends one request and returns the raw response. Throws an `ApiError` for anything but a 2xx answer.
 */
async function send(method: string, path: string, options: RequestOptions = {}): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  const { token } = getSession()
  if (token && options.scope !== 'public') headers.Authorization = `Bearer ${token}`
  let body: BodyInit | undefined
  if (options.body instanceof FormData) {
    body = options.body
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(options.body)
  }
  let response: Response
  try {
    response = await fetch(apiUrl(path, options), { method, headers, body, signal: options.signal })
  } catch (error) {
    if (error instanceof ApiError || (error instanceof DOMException && error.name === 'AbortError')) throw error
    throw new ApiError(0, OFFLINE_ERROR)
  }
  if (!response.ok) {
    let data: unknown = null
    try {
      data = await response.json()
    } catch {
      // The body was empty or not JSON; the generic message is used.
    }
    throw toApiError(response.status, data)
  }
  return response
}

/**
 * Reads the JSON of a response. An empty body (a 204, or a 200 with nothing in it) reads as null.
 */
async function readJson<Data>(response: Response): Promise<Data> {
  if (response.status === 204) return null as Data
  const text = await response.text()
  if (!text) return null as Data
  try {
    return JSON.parse(text) as Data
  } catch {
    throw new ApiError(response.status, GENERIC_ERROR)
  }
}

/**
 * The server's API. Paths are written as the server knows them, such as `/ledger`, and belong to the open
 * business unless `scope` says otherwise.
 */
export const api = {
  /** Gets something. */
  async get<Data>(path: string, options?: RequestOptions): Promise<Data> {
    return readJson<Data>(await send('GET', path, options))
  },

  /** Gets one page of a list, with the totals from the paging headers. */
  async page<Item>(path: string, options?: RequestOptions): Promise<Page<Item>> {
    const response = await send('GET', path, options)
    const items = (await readJson<Item[] | null>(response)) ?? []
    const header = (name: string) => Number(response.headers.get(name) ?? 0) || 0
    return {
      items,
      // A server or proxy that drops the header must not make the list look endless.
      lastPage: response.headers.get('X-Last-Page') !== 'false',
      total: header('X-No-Limit-Count') || items.length,
      limit: header('X-Limit'),
      offset: header('X-Offset'),
    }
  },

  /** Creates something, or runs an action. */
  async post<Data>(path: string, body: unknown = {}, options?: RequestOptions): Promise<Data> {
    return readJson<Data>(await send('POST', path, { ...options, body }))
  },

  /** Replaces something. */
  async put<Data>(path: string, body: unknown = {}, options?: RequestOptions): Promise<Data> {
    return readJson<Data>(await send('PUT', path, { ...options, body }))
  },

  /** Deletes something. */
  async delete<Data = null>(path: string, options?: RequestOptions): Promise<Data> {
    return readJson<Data>(await send('DELETE', path, options))
  },

  /** Gets a file, such as a PDF. The sign-in goes in a header, so a plain link cannot fetch it. */
  async blob(path: string, options?: RequestOptions): Promise<Blob> {
    return (await send('GET', path, options)).blob()
  },
}

/**
 * Hands a file the app made or fetched to the browser to save under a name.
 */
export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  // The browser needs the address for a moment after the click to start the download.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
