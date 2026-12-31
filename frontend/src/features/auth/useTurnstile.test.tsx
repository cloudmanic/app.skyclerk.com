//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fail, json, mockServer } from '../../test/server'
import { CONFIG_PROBLEM, loadTurnstile, SCRIPT_PROBLEM, TURNSTILE_SCRIPT, useTurnstile, WIDGET_PROBLEM, type TurnstileApi, type TurnstileOptions } from './useTurnstile'

/** A stand-in for Cloudflare's script that remembers what it was asked to draw. */
interface FakeTurnstile extends TurnstileApi {
  /** The options of the last check drawn. */
  options: () => TurnstileOptions
}

/** Builds the stand-in. `id` is what drawing a check returns. */
function fakeTurnstile(id: string | null = 'widget-1'): FakeTurnstile {
  let last: TurnstileOptions | null = null
  return {
    render: vi.fn((_container: HTMLElement, options: TurnstileOptions) => {
      last = options
      return id
    }),
    reset: vi.fn(),
    remove: vi.fn(),
    options: () => {
      if (!last) throw new Error('No check was drawn')
      return last
    },
  }
}

/** A form that shows everything the hook returns. */
function Harness() {
  const check = useTurnstile('register')
  return (
    <div>
      <div ref={check.mount} data-testid="slot" />
      <p data-testid="status">{check.status}</p>
      <p data-testid="token">{check.token ?? ''}</p>
      <p data-testid="problem">{check.problem ?? ''}</p>
      <button onClick={check.reset}>reset</button>
      <button onClick={check.retry}>retry</button>
    </div>
  )
}

/** The script tag the hook added to the page, if it did. */
function scriptTag(): HTMLScriptElement | null {
  return document.head.querySelector(`script[src="${TURNSTILE_SCRIPT}"]`)
}

/** Waits for the hook to ask for Cloudflare's script, then pretends it arrived. */
async function arrive(api: TurnstileApi | undefined) {
  await waitFor(() => expect(scriptTag()).not.toBeNull())
  window.turnstile = api
  act(() => void scriptTag()?.dispatchEvent(new Event('load')))
}

/** Answers the key request the way the server does. */
function serverWithKey() {
  return mockServer({ 'GET /registration-config': json({ site_key: 'site-key-1' }) })
}

afterEach(() => {
  delete window.turnstile
  document.head.querySelectorAll('script').forEach((script) => script.remove())
})

describe('useTurnstile', () => {
  it('gets the key, loads the script and draws the check for the named form', async () => {
    serverWithKey()
    const api = fakeTurnstile()
    render(<Harness />)
    expect(screen.getByTestId('status')).toHaveTextContent('loading')
    await arrive(api)

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'))
    expect(api.render).toHaveBeenCalledTimes(1)
    expect(api.render).toHaveBeenCalledWith(screen.getByTestId('slot'), expect.objectContaining({ sitekey: 'site-key-1', action: 'register', size: 'flexible', theme: 'auto' }))
    expect(screen.getByTestId('token')).toBeEmptyDOMElement()
  })

  it('does not load the script twice when it is already on the page', async () => {
    serverWithKey()
    const api = fakeTurnstile()
    window.turnstile = api
    render(<Harness />)
    await waitFor(() => expect(api.render).toHaveBeenCalled())
    expect(scriptTag()).toBeNull()
  })

  it('draws the small check where the wide one does not fit', async () => {
    serverWithKey()
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(272)
    const api = fakeTurnstile()
    window.turnstile = api
    render(<Harness />)
    await waitFor(() => expect(api.render).toHaveBeenCalled())
    expect(api.options().size).toBe('compact')
  })

  it('keeps the token once the check is passed', async () => {
    serverWithKey()
    const api = fakeTurnstile()
    window.turnstile = api
    render(<Harness />)
    await waitFor(() => expect(api.render).toHaveBeenCalled())
    act(() => api.options().callback('token-1'))
    expect(screen.getByTestId('status')).toHaveTextContent('solved')
    expect(screen.getByTestId('token')).toHaveTextContent('token-1')
  })

  it('keeps an answer that arrives while the check is still being drawn', async () => {
    serverWithKey()
    const api = fakeTurnstile()
    vi.mocked(api.render).mockImplementation((_container, options) => {
      options.callback('early-token')
      return 'widget-1'
    })
    window.turnstile = api
    render(<Harness />)
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('solved'))
    expect(screen.getByTestId('token')).toHaveTextContent('early-token')
  })

  it.each(['expired-callback', 'timeout-callback'] as const)('drops the token and starts over on %s', async (event) => {
    serverWithKey()
    const api = fakeTurnstile()
    window.turnstile = api
    render(<Harness />)
    await waitFor(() => expect(api.render).toHaveBeenCalled())
    act(() => api.options().callback('token-1'))
    act(() => api.options()[event]())
    expect(screen.getByTestId('status')).toHaveTextContent('ready')
    expect(screen.getByTestId('token')).toBeEmptyDOMElement()
    expect(api.reset).toHaveBeenCalledWith('widget-1')
  })

  it('reports a check that failed and starts it over on retry', async () => {
    serverWithKey()
    const api = fakeTurnstile()
    window.turnstile = api
    const user = userEvent.setup()
    render(<Harness />)
    await waitFor(() => expect(api.render).toHaveBeenCalled())
    act(() => api.options().callback('token-1'))
    let handled = false
    act(() => {
      handled = api.options()['error-callback']()
    })
    expect(handled).toBe(true)
    expect(screen.getByTestId('status')).toHaveTextContent('failed')
    expect(screen.getByTestId('problem')).toHaveTextContent(WIDGET_PROBLEM)
    expect(screen.getByTestId('token')).toBeEmptyDOMElement()

    await user.click(screen.getByText('retry'))
    expect(screen.getByTestId('status')).toHaveTextContent('ready')
    expect(screen.getByTestId('problem')).toBeEmptyDOMElement()
    expect(api.reset).toHaveBeenCalledWith('widget-1')
    expect(api.render).toHaveBeenCalledTimes(1)
  })

  it('starts the check over when the form asks, because a token works once', async () => {
    serverWithKey()
    const api = fakeTurnstile()
    window.turnstile = api
    const user = userEvent.setup()
    render(<Harness />)
    await waitFor(() => expect(api.render).toHaveBeenCalled())
    act(() => api.options().callback('token-1'))
    await user.click(screen.getByText('reset'))
    expect(screen.getByTestId('status')).toHaveTextContent('ready')
    expect(screen.getByTestId('token')).toBeEmptyDOMElement()
    expect(api.reset).toHaveBeenCalledWith('widget-1')
  })

  it('does nothing on reset before a check is drawn', async () => {
    mockServer({ 'GET /registration-config': fail('Registration is temporarily unavailable. Please try again later.', 503) })
    const user = userEvent.setup()
    render(<Harness />)
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('failed'))
    await user.click(screen.getByText('reset'))
    expect(screen.getByTestId('status')).toHaveTextContent('failed')
  })

  it('shows what the server said when sign-up is not set up, and asks again on retry', async () => {
    const server = mockServer({ 'GET /registration-config': fail('Registration is temporarily unavailable. Please try again later.', 503) })
    const api = fakeTurnstile()
    const user = userEvent.setup()
    render(<Harness />)
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('failed'))
    expect(screen.getByTestId('problem')).toHaveTextContent('Registration is temporarily unavailable. Please try again later.')
    expect(scriptTag()).toBeNull()

    server.on({ 'GET /registration-config': json({ site_key: 'site-key-2' }) })
    window.turnstile = api
    await user.click(screen.getByText('retry'))
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'))
    expect(api.options().sitekey).toBe('site-key-2')
    expect(server.calls('GET /registration-config')).toHaveLength(2)
  })

  it('uses its own words when the server gives none for a missing key', async () => {
    mockServer({ 'GET /registration-config': { status: 500 } })
    render(<Harness />)
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('failed'))
    expect(screen.getByTestId('problem')).toHaveTextContent(CONFIG_PROBLEM)
  })

  it('says so when the server cannot be reached for the key', async () => {
    mockServer({
      'GET /registration-config': () => {
        throw new TypeError('Failed to fetch')
      },
    })
    render(<Harness />)
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('failed'))
    expect(screen.getByTestId('problem')).toHaveTextContent('We could not reach Skyclerk.')
  })

  it('says so when the script cannot load, and loads it again on retry', async () => {
    serverWithKey()
    const api = fakeTurnstile()
    const user = userEvent.setup()
    render(<Harness />)
    await waitFor(() => expect(scriptTag()).not.toBeNull())
    act(() => void scriptTag()?.dispatchEvent(new Event('error')))

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('failed'))
    expect(screen.getByTestId('problem')).toHaveTextContent(SCRIPT_PROBLEM)
    expect(scriptTag()).toBeNull()

    await user.click(screen.getByText('retry'))
    expect(screen.getByTestId('status')).toHaveTextContent('loading')
    await arrive(api)
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'))
  })

  it('treats a script that loaded without its API as not loaded', async () => {
    serverWithKey()
    render(<Harness />)
    await arrive(undefined)
    await waitFor(() => expect(screen.getByTestId('problem')).toHaveTextContent(SCRIPT_PROBLEM))
  })

  it('reports a check that could not be drawn', async () => {
    serverWithKey()
    window.turnstile = fakeTurnstile(null)
    render(<Harness />)
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('failed'))
    expect(screen.getByTestId('problem')).toHaveTextContent(WIDGET_PROBLEM)
  })

  it('removes the check when the form leaves the page', async () => {
    serverWithKey()
    const api = fakeTurnstile()
    window.turnstile = api
    const { unmount } = render(<Harness />)
    await waitFor(() => expect(api.render).toHaveBeenCalled())
    unmount()
    expect(api.remove).toHaveBeenCalledWith('widget-1')
  })

  it('draws nothing when the form left before the script arrived', async () => {
    serverWithKey()
    const api = fakeTurnstile()
    const { unmount } = render(<Harness />)
    await waitFor(() => expect(scriptTag()).not.toBeNull())
    const script = scriptTag()
    unmount()
    window.turnstile = api
    script?.dispatchEvent(new Event('load'))
    await Promise.resolve()
    expect(api.render).not.toHaveBeenCalled()
  })
})

describe('loadTurnstile', () => {
  it('shares one script between callers that ask at the same time', async () => {
    const api = fakeTurnstile()
    const first = loadTurnstile()
    const second = loadTurnstile()
    expect(document.head.querySelectorAll(`script[src="${TURNSTILE_SCRIPT}"]`)).toHaveLength(1)
    window.turnstile = api
    scriptTag()?.dispatchEvent(new Event('load'))
    await expect(first).resolves.toBe(api)
    await expect(second).resolves.toBe(api)
  })
})
