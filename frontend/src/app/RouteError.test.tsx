//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { isStaleBuild, RouteError } from './RouteError'

/** Draws the app with one screen that breaks in the given way while it is drawn. */
function renderBroken(error: unknown) {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  /** A screen that fails. */
  function Broken(): never {
    throw error
  }
  const router = createMemoryRouter([{ path: '/', Component: Broken, ErrorBoundary: RouteError }])
  return render(<RouterProvider router={router} />)
}

describe('isStaleBuild', () => {
  it.each([
    'Failed to fetch dynamically imported module: https://app.example.test/assets/LedgerScreen-abc123.js',
    'Importing a module script failed.',
    'error loading dynamically imported module',
    "'text/html' is not a valid JavaScript MIME type.",
    'Unable to preload CSS for /assets/LedgerScreen-abc123.css',
    'FAILED TO FETCH DYNAMICALLY IMPORTED MODULE',
  ])('knows "%s" as a part of the app that could not be downloaded', (message) => {
    expect(isStaleBuild(new TypeError(message))).toBe(true)
  })

  it('knows such a failure when it is not an Error object', () => {
    expect(isStaleBuild('Importing a module script failed.')).toBe(true)
  })

  it.each([new Error('Cannot read properties of undefined'), new Error(''), 'Something broke', null, undefined, 42, { message: 'Importing a module script failed.' }])('does not take %j for one', (error) => {
    expect(isStaleBuild(error)).toBe(false)
  })
})

describe('RouteError', () => {
  it('says the screen ran into a problem and offers a reload', () => {
    renderBroken(new Error('Cannot read properties of undefined'))
    expect(screen.getByText('That did not work')).toBeInTheDocument()
    expect(screen.getByText('This screen ran into a problem. Reload the page to try again.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument()
  })

  it('does not show the error\'s own words to the user', () => {
    renderBroken(new Error('Cannot read properties of undefined'))
    expect(screen.queryByText(/Cannot read properties/)).toBeNull()
  })

  it('says a new version is out when a part of the app could not be downloaded', () => {
    renderBroken(new TypeError('Failed to fetch dynamically imported module: https://app.example.test/assets/LedgerScreen-abc123.js'))
    expect(screen.getByText('New version')).toBeInTheDocument()
    expect(screen.getByText('Skyclerk was updated while this page was open. Reload to get the new version.')).toBeInTheDocument()
    expect(screen.queryByText('That did not work')).toBeNull()
  })

  it('reloads the page when asked', async () => {
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    renderBroken(new Error('boom'))
    await userEvent.click(screen.getByRole('button', { name: 'Reload' }))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('shows for something thrown that is not an Error', () => {
    renderBroken('just a string')
    expect(screen.getByText('That did not work')).toBeInTheDocument()
  })
})
