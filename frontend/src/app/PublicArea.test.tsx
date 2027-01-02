//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../test/render'
import { mockServer } from '../test/server'
import { PublicArea } from './PublicArea'

describe('PublicArea', () => {
  it.each([true, false])('draws the page inside it and asks the server for nothing, signed in: %s', async (signedIn) => {
    const server = mockServer()
    const routes = [{ Component: PublicArea, children: [{ path: '/i/:token', element: <p>The page</p> }] }]
    const { location } = renderScreen(null, { route: '/i/abc', path: '/__unused', routes, signedIn })
    expect(screen.getByText('The page')).toBeInTheDocument()
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(location()).toBe('/i/abc')
    expect(server.requests).toHaveLength(0)
  })

  it('starts a page at its top', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const children = ['/i/:token', '/c/:token'].map((path) => ({ path, element: <p>{path}</p> }))
    const { router } = renderScreen(null, { route: '/i/abc', path: '/__unused', routes: [{ Component: PublicArea, children }], signedIn: false })
    scrollTo.mockClear()
    await act(() => router.navigate('/c/abc'))
    expect(screen.getByText('/c/:token')).toBeInTheDocument()
    expect(scrollTo).toHaveBeenCalledWith(0, 0)
  })
})
