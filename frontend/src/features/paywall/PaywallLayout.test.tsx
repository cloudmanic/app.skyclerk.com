//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getSession, setAccountId } from '../../lib/session'
import { renderScreen, TEST_ACCOUNT } from '../../test/render'
import { fail, json, mockServer, type Handler } from '../../test/server'
import { PaywallLayout } from './PaywallLayout'
import { ME_ROUTE, meWith, OTHER_ACCOUNT } from './testing'

/** Draws a paywall screen with something in it. */
function renderLayout(me: Handler = json(meWith()), props: Partial<Parameters<typeof PaywallLayout>[0]> = {}) {
  const server = mockServer({ [ME_ROUTE]: me })
  const view = renderScreen(
    <PaywallLayout title="Plans" headline="One price." {...props}>
      <p>The page</p>
    </PaywallLayout>,
    { route: '/paywall' },
  )
  return { ...view, server }
}

describe('PaywallLayout', () => {
  it('waits for the signed-in person before it draws the screen', async () => {
    let arrive: (reply: ReturnType<typeof json>) => void = () => {}
    renderLayout(() => new Promise((resolve) => (arrive = resolve)))
    expect(screen.getByText('Opening your account…')).toBeInTheDocument()
    expect(screen.queryByText('The page')).not.toBeInTheDocument()
    arrive(json(meWith()))
    expect(await screen.findByText('The page')).toBeInTheDocument()
  })

  it('draws the headline, the business, the content and the ways out, with no app menu', async () => {
    renderLayout()
    expect(await screen.findByRole('heading', { level: 1, name: 'Plans' })).toHaveTextContent('One price.')
    expect(screen.getByText('Hilltop Bakery')).toBeInTheDocument()
    expect(screen.getByText('The page')).toBeInTheDocument()
    expect(screen.getByTestId('ways-out')).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(document.title).toContain('Plans')
  })

  it('leaves the ways out away where nobody is held up', async () => {
    renderLayout(json(meWith()), { noWaysOut: true })
    expect(await screen.findByText('The page')).toBeInTheDocument()
    expect(screen.queryByTestId('ways-out')).not.toBeInTheDocument()
  })

  it('shows a way back and the buttons at the foot', async () => {
    renderLayout(json(meWith()), { back: '/paywall/plans', backLabel: 'Plans', bottom: <button type="button">Go on</button> })
    expect(await screen.findByRole('link', { name: /Plans/ })).toHaveAttribute('href', '/paywall/plans')
    expect(screen.getByRole('button', { name: 'Go on' })).toBeInTheDocument()
  })

  it('sends its form from the button at the foot without reloading the page', async () => {
    const onSubmit = vi.fn()
    const { user } = renderLayout(json(meWith()), { onSubmit, bottom: <button type="submit">Pay</button> })
    await user.click(await screen.findByRole('button', { name: 'Pay' }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('has no form on a screen that sends nothing', async () => {
    const { container } = renderLayout()
    await screen.findByText('The page')
    expect(container.querySelector('form')).toBeNull()
  })

  it('decodes a business name the server stored escaped', async () => {
    renderLayout(json(meWith([{ ...TEST_ACCOUNT, name: 'Tom &amp; Sons' }])))
    expect(await screen.findByText('Tom & Sons')).toBeInTheDocument()
  })

  it('opens the person’s first business when the stored one is not theirs', async () => {
    const view = renderLayout(json(meWith([OTHER_ACCOUNT])))
    expect(await screen.findByText('Wells Rentals')).toBeInTheDocument()
    expect(getSession().accountId).toBe(OTHER_ACCOUNT.id)
    expect(view.location()).toBe('/paywall')
  })

  it('opens the first business when none is stored', async () => {
    const server = mockServer({ [ME_ROUTE]: json(meWith()) })
    renderScreen(
      <PaywallLayout title="Plans" headline="One price.">
        <p>The page</p>
      </PaywallLayout>,
      { route: '/paywall' },
    )
    setAccountId(null)
    expect(await screen.findByText('The page')).toBeInTheDocument()
    expect(getSession().accountId).toBe(TEST_ACCOUNT.id)
    expect(server.calls(ME_ROUTE)).toHaveLength(1)
  })

  it('lets someone with no business at all sign out', async () => {
    const { user, location } = renderLayout(json(meWith([])))
    expect(await screen.findByText('No business to open')).toBeInTheDocument()
    expect(screen.getByText(/help@skyclerk.com/)).toBeInTheDocument()
    expect(screen.queryByText('The page')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('paywall-sign-out'))
    await waitFor(() => expect(location()).toBe('/login'))
    expect(getSession().token).toBeNull()
  })

  it('treats a missing list of businesses as none', async () => {
    renderLayout(json({ ...meWith(), accounts: null }))
    expect(await screen.findByText('No business to open')).toBeInTheDocument()
  })

  it('signs out when the server no longer accepts the sign-in', async () => {
    const { location } = renderLayout(fail('Unauthorized', 401))
    await waitFor(() => expect(location()).toBe('/login'))
    expect(getSession().token).toBeNull()
  })

  it('says so when the person cannot be loaded, and tries again when asked', async () => {
    const { user, server } = renderLayout(fail('The server is having a bad day.', 500))
    expect(await screen.findByText('The server is having a bad day.')).toBeInTheDocument()
    expect(getSession().token).toBe('test-token')
    server.on({ [ME_ROUTE]: json(meWith()) })
    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByText('The page')).toBeInTheDocument()
  })
})
