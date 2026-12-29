//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { vi } from 'vitest'

/** One request the app made during a test. */
export interface SeenRequest {
  method: string
  /** The path without the server's address, such as `/api/v3/1/ledger`. */
  path: string
  query: Record<string, string>
  /** The JSON body, already read. A form upload is given as the `FormData` itself. */
  body: unknown
  headers: Record<string, string>
}

/** What a pretend endpoint answers. */
export interface Reply {
  status?: number
  body?: unknown
  headers?: Record<string, string>
}

/** A pretend endpoint: a fixed answer, or a function of the request. */
export type Handler = Reply | ((request: SeenRequest) => Reply | Promise<Reply>)

/** Answers with JSON and status 200. */
export function json(body: unknown, headers: Record<string, string> = {}): Reply {
  return { status: 200, body, headers }
}

/** Answers with one page of a list and the paging headers the server sends. */
export function page(items: unknown[], { lastPage = true, total = items.length, limit = 25, offset = 0 } = {}): Reply {
  return { status: 200, body: items, headers: { 'X-Last-Page': String(lastPage), 'X-No-Limit-Count': String(total), 'X-Limit': String(limit), 'X-Offset': String(offset) } }
}

/** Answers the way the server refuses something: a status and one message. */
export function fail(message: string, status = 400): Reply {
  return { status, body: { error: message } }
}

/** Answers the way the server refuses a form: a message for each field. */
export function failFields(fields: Record<string, string>, status = 400): Reply {
  return { status, body: { errors: fields } }
}

/** Answers "done, nothing to say". */
export const NO_CONTENT: Reply = { status: 204 }

/** A pretend server and the requests it has seen. */
export interface MockServer {
  /** Every request so far, oldest first. */
  requests: SeenRequest[]
  /** The requests to one endpoint, such as `calls('POST /api/v3/1/ledger')`. */
  calls: (route: string) => SeenRequest[]
  /** Adds or replaces endpoints after the start. */
  on: (routes: Record<string, Handler>) => void
}

/**
 * Stands in for the server in a test. Give it the endpoints the screen will call, written as
 * `'GET /api/v3/1/ledger'`. A request to anything else fails the test with a clear message.
 */
export function mockServer(routes: Record<string, Handler> = {}): MockServer {
  const table = new Map<string, Handler>(Object.entries(routes))
  const requests: SeenRequest[] = []

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://skyclerk.test')
    const method = (init.method ?? 'GET').toUpperCase()
    let body: unknown = init.body
    if (typeof init.body === 'string') {
      try {
        body = JSON.parse(init.body)
      } catch {
        body = init.body
      }
    }
    const request: SeenRequest = { method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, headers: (init.headers ?? {}) as Record<string, string> }
    requests.push(request)
    const handler = table.get(`${method} ${url.pathname}`)
    if (!handler) throw new Error(`No pretend endpoint for ${method} ${url.pathname}`)
    const reply = typeof handler === 'function' ? await handler(request) : handler
    const status = reply.status ?? 200
    const hasBody = reply.body !== undefined && status !== 204
    if (hasBody && reply.body instanceof Blob) {
      // The response is built outside the page and does not know the page's kind of Blob, so a file goes in as bytes with its type.
      const type: Record<string, string> = reply.body.type ? { 'Content-Type': reply.body.type } : {}
      return new Response(await reply.body.arrayBuffer(), { status, headers: { ...type, ...reply.headers } })
    }
    return new Response(hasBody ? JSON.stringify(reply.body) : null, { status, headers: reply.headers })
  })
  vi.stubGlobal('fetch', fetchMock)

  return {
    requests,
    calls: (route) => requests.filter((request) => `${request.method} ${request.path}` === route),
    on: (more) => Object.entries(more).forEach(([route, handler]) => table.set(route, handler)),
  }
}
