//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Me } from '../../api/types'
import { getSession } from '../../lib/session'
import { renderScreen, TEST_ACCOUNT } from '../../test/render'
import { fail, json, mockServer, NO_CONTENT, type Handler } from '../../test/server'
import { ME_ROUTE, MEMBER_ME, meWith, OTHER_ACCOUNT } from './testing'
import { WaysOut } from './WaysOut'

const DELETE_ROUTE = 'POST /api/v3/1/account/delete'
const LOGOUT_ROUTE = 'GET /oauth/logout'

/** Draws the ways out for a person, and waits until that person has loaded. */
async function renderWaysOut(me: Me = meWith(), routes: Record<string, Handler> = {}) {
  const server = mockServer({ [ME_ROUTE]: json(me), ...routes })
  const view = renderScreen(<WaysOut />, { route: '/paywall' })
  await waitFor(() => expect(server.calls(ME_ROUTE)).toHaveLength(1))
  await screen.findByTestId('paywall-sign-out')
  return { ...view, server }
}

describe('WaysOut', () => {
  it('offers the owner of one business a way to sign out and to close it, and where to write', async () => {
    await renderWaysOut()
    expect(await screen.findByTestId('paywall-close-account')).toHaveTextContent('Close this account')
    expect(screen.getByTestId('paywall-sign-out')).toHaveTextContent('Sign out')
    expect(screen.queryByTestId('paywall-switch')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'help@skyclerk.com' })).toHaveAttribute('href', 'mailto:help@skyclerk.com')
    expect(screen.getByTestId('ways-out')).toHaveTextContent('close this account and delete its data')
  })

  it('does not let a member close a business they do not own', async () => {
    await renderWaysOut(MEMBER_ME)
    await waitFor(() => expect(screen.getByTestId('ways-out')).toHaveTextContent('Sign out and come back later. If you have'))
    expect(screen.queryByTestId('paywall-close-account')).not.toBeInTheDocument()
    expect(screen.getByTestId('paywall-sign-out')).toBeInTheDocument()
  })

  it('signs out here and on the server', async () => {
    const { user, server, location, client } = await renderWaysOut(meWith(), { [LOGOUT_ROUTE]: NO_CONTENT })
    await user.click(screen.getByTestId('paywall-sign-out'))
    await waitFor(() => expect(location()).toBe('/login'))
    expect(getSession().token).toBeNull()
    // Nothing that was loaded for this person may be left for the next one who signs in here.
    expect(client.getQueryCache().getAll().filter((query) => query.state.data !== undefined)).toHaveLength(0)
    expect(server.calls(LOGOUT_ROUTE)[0].query).toEqual({ access_token: 'test-token' })
  })

  it('signs out here even when the server cannot be told', async () => {
    const { user, location } = await renderWaysOut(meWith(), { [LOGOUT_ROUTE]: fail('No.', 500) })
    await user.click(screen.getByTestId('paywall-sign-out'))
    await waitFor(() => expect(location()).toBe('/login'))
    expect(getSession().token).toBeNull()
  })

  it('opens another of the person’s businesses', async () => {
    const { user, location } = await renderWaysOut(meWith([TEST_ACCOUNT, OTHER_ACCOUNT]))
    await user.click(await screen.findByTestId('paywall-switch'))
    const picker = screen.getByTestId('picker')
    // Only the businesses that are not open are worth offering.
    expect(within(picker).queryByText('Hilltop Bakery')).not.toBeInTheDocument()
    await user.click(within(picker).getByRole('radio', { name: /Wells Rentals/ }))
    await waitFor(() => expect(location()).toBe('/'))
    expect(getSession().accountId).toBe(OTHER_ACCOUNT.id)
    expect(getSession().token).toBe('test-token')
  })

  it('stays put when no other business is picked', async () => {
    const { user, location } = await renderWaysOut(meWith([TEST_ACCOUNT, OTHER_ACCOUNT]))
    await user.click(await screen.findByTestId('paywall-switch'))
    await user.click(screen.getByTestId('picker-cancel'))
    expect(location()).toBe('/paywall')
    expect(getSession().accountId).toBe(TEST_ACCOUNT.id)
  })

  it('asks before closing the account, and keeps it on a no', async () => {
    const { user, server, location } = await renderWaysOut()
    await user.click(await screen.findByTestId('paywall-close-account'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Close this account?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Are you sure you want to delete Hilltop Bakery? All of its data will be lost forever.')
    expect(screen.getByTestId('dialog-confirm')).toHaveTextContent('Delete')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(server.calls(DELETE_ROUTE)).toHaveLength(0)
    expect(location()).toBe('/paywall')
  })

  it('signs out after closing the person’s last account', async () => {
    const { user, server, location } = await renderWaysOut(meWith(), { [DELETE_ROUTE]: json([]) })
    await user.click(await screen.findByTestId('paywall-close-account'))
    await user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(location()).toBe('/login'))
    expect(server.calls(DELETE_ROUTE)).toHaveLength(1)
    expect(getSession().token).toBeNull()
    expect(screen.getByTestId('toast')).toHaveTextContent('Your account was successfully deleted.')
  })

  it('signs out when the server answers a closed account with nothing', async () => {
    const { user, location } = await renderWaysOut(meWith(), { [DELETE_ROUTE]: json(null) })
    await user.click(await screen.findByTestId('paywall-close-account'))
    await user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(location()).toBe('/login'))
    expect(getSession().token).toBeNull()
  })

  it('opens an account that is left after closing one, and stays signed in', async () => {
    const { user, server, location } = await renderWaysOut(meWith([TEST_ACCOUNT, OTHER_ACCOUNT]), { [DELETE_ROUTE]: json([OTHER_ACCOUNT]) })
    server.on({ [ME_ROUTE]: json(meWith([OTHER_ACCOUNT])) })
    await user.click(await screen.findByTestId('paywall-close-account'))
    await user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(location()).toBe('/'))
    expect(getSession().accountId).toBe(OTHER_ACCOUNT.id)
    expect(getSession().token).toBe('test-token')
    // The list of businesses is loaded again, so the closed one is gone from every screen.
    await waitFor(() => expect(server.calls(ME_ROUTE)).toHaveLength(2))
    expect(screen.getByTestId('toast')).toHaveTextContent('Your account was successfully deleted.')
  })

  it('shows the server’s reason when the account cannot be closed, and lets the person try again', async () => {
    const { user, server, location } = await renderWaysOut(meWith(), { [DELETE_ROUTE]: fail('You must be the account owner to delete an account.') })
    await user.click(await screen.findByTestId('paywall-close-account'))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('You must be the account owner to delete an account.')
    expect(location()).toBe('/paywall')
    expect(getSession().token).toBe('test-token')

    server.on({ [DELETE_ROUTE]: json([]) })
    await user.click(screen.getByTestId('paywall-close-account'))
    expect(screen.queryByTestId('form-error')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(location()).toBe('/login'))
  })

  it('says so in its own words when the server gives no reason', async () => {
    const { user } = await renderWaysOut(meWith(), { [DELETE_ROUTE]: { status: 500 } })
    await user.click(await screen.findByTestId('paywall-close-account'))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByTestId('form-error')).toBeInTheDocument()
    expect(screen.getByTestId('form-error').textContent).not.toBe('')
  })
})
