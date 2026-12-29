//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../lib/api'
import { getSession, isSignedIn, signIn } from '../lib/session'
import { renderScreen } from '../test/render'
import { fail, failFields, json, mockServer, NO_CONTENT, type Handler } from '../test/server'
import { Ping, PING_EVERY_MS, pingVerdict } from './Ping'

const PING = 'GET /api/v3/1/ping'

/** Lets the answers that are on their way arrive, and moves the clock on by some milliseconds. */
async function wait(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

/** Draws the check-in on every address of a small app whose server answers pings the given way. */
async function renderPing(answer: Handler, { route = '/ledger', signedIn = true } = {}) {
  const server = mockServer({ [PING]: answer })
  const rendered = renderScreen(<Ping />, { route, path: '*', signedIn })
  await wait()
  return { ...rendered, server }
}

/** Makes the browser say the tab is hidden or shown, and tells the page it changed. */
function setTabHidden(hidden: boolean) {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden)
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

beforeEach(() => {
  vi.useFakeTimers()
})

describe('pingVerdict', () => {
  it('stays for a business in good standing', () => {
    expect(pingVerdict({ status: 'ok' })).toBe('stay')
  })

  it.each(['expired', 'delinquent'])('goes to the paywall for a business that is %s', (status) => {
    expect(pingVerdict({ status })).toBe('paywall')
  })

  it('signs out when the server says so, in its answer or by refusing the sign-in', () => {
    expect(pingVerdict({ status: 'logout' })).toBe('logout')
    expect(pingVerdict(null, new ApiError(401, 'Authorization Failed (#002)'))).toBe('logout')
  })

  it.each([null, {}, { status: '' }, { status: 'something-new' }, { status: 'EXPIRED' }])('stays for the answer %j, which it does not know', (answer) => {
    expect(pingVerdict(answer)).toBe('stay')
  })

  it.each([new ApiError(0, 'We could not reach Skyclerk.'), new ApiError(500, 'Broken.'), new ApiError(400, 'Account not found.'), new ApiError(403, 'No.'), new TypeError('Failed to fetch'), 'oops'])(
    'stays after the failure %s, so a weak signal signs no one out',
    (error) => {
      expect(pingVerdict(null, error)).toBe('stay')
    },
  )
})

describe('Ping', () => {
  it('draws nothing', async () => {
    const { container } = await renderPing(json({ status: 'ok' }))
    expect(container.textContent).toBe('')
    expect(container.querySelector('a, button, p, h1')).toBeNull()
  })

  it('asks the server about the open business as soon as it starts, and changes nothing when all is well', async () => {
    const { server, location } = await renderPing(json({ status: 'ok' }))
    expect(server.calls(PING)).toHaveLength(1)
    expect(server.requests[0].headers).toMatchObject({ Authorization: 'Bearer test-token' })
    expect(location()).toBe('/ledger')
    expect(isSignedIn()).toBe(true)
  })

  it('asks again every ten seconds', async () => {
    expect(PING_EVERY_MS).toBe(10_000)
    const { server } = await renderPing(json({ status: 'ok' }))
    await wait(9_999)
    expect(server.calls(PING)).toHaveLength(1)
    await wait(1)
    expect(server.calls(PING)).toHaveLength(2)
    await wait(30_000)
    expect(server.calls(PING)).toHaveLength(5)
  })

  it.each(['expired', 'delinquent'])('sends a business that is %s to the paywall, still signed in', async (status) => {
    const { location } = await renderPing(json({ status }), { route: '/ledger?type=income' })
    expect(location()).toBe('/paywall')
    expect(isSignedIn()).toBe(true)
  })

  it('sends a business to the paywall when its standing changes while the app is open', async () => {
    let status = 'ok'
    const { location } = await renderPing(() => json({ status }))
    expect(location()).toBe('/ledger')
    status = 'expired'
    await wait(PING_EVERY_MS)
    expect(location()).toBe('/paywall')
  })

  it('leaves someone who is already on the paywall where they are', async () => {
    const { location, server } = await renderPing(json({ status: 'expired' }), { route: '/paywall/payment?plan=Yearly' })
    expect(location()).toBe('/paywall/payment?plan=Yearly')
    await wait(PING_EVERY_MS)
    expect(location()).toBe('/paywall/payment?plan=Yearly')
    expect(server.calls(PING)).toHaveLength(2)
  })

  it('signs out and shows the sign-in screen when the server says to log out', async () => {
    const { location, client } = await renderPing(json({ status: 'logout' }))
    expect(isSignedIn()).toBe(false)
    expect(getSession().accountId).toBeNull()
    expect(location()).toBe('/login')
    expect(client.getQueryCache().getAll()).toHaveLength(0)
  })

  it('signs out when the server no longer accepts the sign-in', async () => {
    const { location } = await renderPing(failFields({ system: 'Authorization Failed (#002)' }, 401))
    expect(isSignedIn()).toBe(false)
    expect(location()).toBe('/login')
  })

  it('drops everything that was loaded when it signs out', async () => {
    const server = mockServer({ [PING]: json({ status: 'ok' }) })
    const { client } = renderScreen(<Ping />, { route: '/ledger', path: '*' })
    client.setQueryData(['account', 1, 'ledger'], [{ id: 1 }])
    await wait()
    expect(client.getQueryData(['account', 1, 'ledger'])).toEqual([{ id: 1 }])
    server.on({ [PING]: json({ status: 'logout' }) })
    await wait(PING_EVERY_MS)
    expect(client.getQueryData(['account', 1, 'ledger'])).toBeUndefined()
  })

  it('stops asking once it has signed out', async () => {
    const { server } = await renderPing(json({ status: 'logout' }))
    await wait(PING_EVERY_MS * 3)
    expect(server.calls(PING)).toHaveLength(1)
  })

  it.each<[string, Handler]>([
    ['the server is broken', fail('Internal error.', 500)],
    ['the business is not found', fail('Account not found.', 400)],
    ['the answer is empty', NO_CONTENT],
    ['the answer is not one it knows', json({ status: 'trial' })],
    ['the answer is not an object', json('ok')],
  ])('changes nothing when %s', async (_why, answer) => {
    const { location } = await renderPing(answer)
    expect(location()).toBe('/ledger')
    expect(isSignedIn()).toBe(true)
  })

  it('changes nothing when the server cannot be reached, and tries again later', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    vi.stubGlobal('fetch', fetchMock)
    const { location } = renderScreen(<Ping />, { route: '/ledger', path: '*' })
    await wait()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(location()).toBe('/ledger')
    expect(isSignedIn()).toBe(true)
    await wait(PING_EVERY_MS)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(isSignedIn()).toBe(true)
  })

  it('asks nothing while nobody is signed in', async () => {
    const { server } = await renderPing(json({ status: 'ok' }), { route: '/login', signedIn: false })
    await wait(PING_EVERY_MS * 2)
    expect(server.requests).toHaveLength(0)
  })

  it('asks nothing until a business is open', async () => {
    signIn({ token: 'test-token', userId: 7 })
    const { server } = await renderPing(json({ status: 'ok' }), { signedIn: false })
    await wait(PING_EVERY_MS)
    expect(server.requests).toHaveLength(0)
  })

  it('starts asking the moment someone signs in', async () => {
    const { server } = await renderPing(json({ status: 'ok' }), { route: '/login', signedIn: false })
    act(() => signIn({ token: 'test-token', userId: 7, accountId: 1 }))
    await wait()
    expect(server.calls(PING)).toHaveLength(1)
  })

  it('asks about the other business right after a switch', async () => {
    const server = mockServer({ [PING]: json({ status: 'ok' }), 'GET /api/v3/2/ping': json({ status: 'expired' }) })
    const { location } = renderScreen(<Ping />, { route: '/ledger', path: '*' })
    await wait()
    expect(location()).toBe('/ledger')
    act(() => signIn({ token: 'test-token', userId: 7, accountId: 2 }))
    await wait()
    expect(server.calls('GET /api/v3/2/ping')).not.toHaveLength(0)
    expect(server.calls(PING)).toHaveLength(1)
    expect(location()).toBe('/paywall')
  })

  it('asks nothing while the tab is hidden', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    const { server } = await renderPing(json({ status: 'expired' }))
    await wait(PING_EVERY_MS * 3)
    expect(server.requests).toHaveLength(0)
  })

  it('asks at once when the tab is shown again', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    const { server } = await renderPing(json({ status: 'ok' }))
    setTabHidden(false)
    await wait()
    expect(server.calls(PING)).toHaveLength(1)
  })

  it('acts on what it learns when the tab is shown again', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    const { location } = await renderPing(json({ status: 'expired' }))
    expect(location()).toBe('/ledger')
    setTabHidden(false)
    await wait()
    expect(location()).toBe('/paywall')
  })

  it('does not ask when the tab is hidden after it was shown', async () => {
    const { server } = await renderPing(json({ status: 'ok' }))
    setTabHidden(true)
    await wait(PING_EVERY_MS)
    expect(server.calls(PING)).toHaveLength(1)
  })

  it('stops asking when it is taken off the screen', async () => {
    const { server, unmount } = await renderPing(json({ status: 'ok' }))
    unmount()
    await wait(PING_EVERY_MS * 3)
    document.dispatchEvent(new Event('visibilitychange'))
    await wait()
    expect(server.calls(PING)).toHaveLength(1)
  })

  it('does not act on an answer that comes after it was taken off the screen', async () => {
    let answerNow: (reply: ReturnType<typeof json>) => void = () => {}
    const server = mockServer({ [PING]: () => new Promise((resolve) => (answerNow = resolve)) })
    const { unmount, router } = renderScreen(<Ping />, { route: '/ledger', path: '*' })
    await wait()
    expect(server.calls(PING)).toHaveLength(1)
    unmount()
    answerNow(json({ status: 'logout' }))
    await wait()
    expect(isSignedIn()).toBe(true)
    expect(router.state.location.pathname).toBe('/ledger')
  })
})
