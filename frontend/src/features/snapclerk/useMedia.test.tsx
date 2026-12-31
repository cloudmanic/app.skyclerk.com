//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TOUCH, useMedia, WIDE } from './useMedia'

/** Stands in for the browser's media queries, and lets a test change which ones match. */
function stubMedia(matching: string[]) {
  const on = new Set(matching)
  const listeners = new Map<string, Set<() => void>>()
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      get matches() {
        return on.has(query)
      },
      media: query,
      addEventListener: (_: string, notify: () => void) => {
        if (!listeners.has(query)) listeners.set(query, new Set())
        listeners.get(query)?.add(notify)
      },
      removeEventListener: (_: string, notify: () => void) => listeners.get(query)?.delete(notify),
    })),
  )
  return {
    listeners,
    /** Makes a query match or not, and tells whoever listens. */
    set(query: string, matches: boolean) {
      if (matches) on.add(query)
      else on.delete(query)
      listeners.get(query)?.forEach((notify) => notify())
    },
  }
}

/** Draws what the hook says for a query. */
function Probe({ query }: { query: string }) {
  return <p data-testid="probe">{useMedia(query) ? 'yes' : 'no'}</p>
}

describe('useMedia', () => {
  it('says whether the query matches', () => {
    stubMedia([WIDE])
    render(<Probe query={WIDE} />)
    expect(screen.getByTestId('probe')).toHaveTextContent('yes')
  })

  it('says no for a query that does not match', () => {
    stubMedia([WIDE])
    render(<Probe query={TOUCH} />)
    expect(screen.getByTestId('probe')).toHaveTextContent('no')
  })

  it('follows the window when it changes', () => {
    const media = stubMedia([])
    render(<Probe query={WIDE} />)
    expect(screen.getByTestId('probe')).toHaveTextContent('no')
    act(() => media.set(WIDE, true))
    expect(screen.getByTestId('probe')).toHaveTextContent('yes')
    act(() => media.set(WIDE, false))
    expect(screen.getByTestId('probe')).toHaveTextContent('no')
  })

  it('stops listening when it leaves the screen', () => {
    const media = stubMedia([])
    const { unmount } = render(<Probe query={WIDE} />)
    expect(media.listeners.get(WIDE)?.size).toBe(1)
    unmount()
    expect(media.listeners.get(WIDE)?.size).toBe(0)
  })
})
