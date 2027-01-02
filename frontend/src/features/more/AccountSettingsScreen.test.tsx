//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Me } from '../../api/types'
import { profileFixture } from '../../api/testing'
import { renderScreen, TEST_ACCOUNT, TEST_ME } from '../../test/render'
import { fail, failFields, json, mockServer, type Handler } from '../../test/server'
import { AccountSettingsScreen } from './AccountSettingsScreen'
import { LINKS } from './MoreScreen'
import { accountRoutes, at, JANE, makeBilling, ME_MEMBER, meRoute, SAM, SAM_OWNS, STRIPE_ACTIVE } from './testData'

const PUT = `PUT ${at('/account')}`
const USERS = `GET ${at('/users')}`
const MEMBERS = `GET ${at('/members')}`
const BILLING = `GET ${at('/account/billing')}`

/** Draws the account settings for a person once the account has loaded. */
async function renderSettings(me: Me = TEST_ME, routes: Record<string, Handler> = {}) {
  const server = mockServer({ ...meRoute(me), [USERS]: json([JANE, SAM]), [MEMBERS]: json(SAM_OWNS), [BILLING]: json(makeBilling()), ...routes })
  const rendered = renderScreen(<AccountSettingsScreen />, { route: '/settings/account' })
  await waitFor(() => expect(screen.queryByText('Loading the account…')).not.toBeInTheDocument())
  return { server, ...rendered }
}

describe('AccountSettingsScreen as a member', () => {
  it('shows the values, names the owner and offers no way to change anything', async () => {
    // The list of users is closed to a member.
    const { server } = await renderSettings(ME_MEMBER, { [USERS]: fail('You cannot do this.', 403) })
    expect(screen.getByText('Hilltop Bakery')).toBeInTheDocument()
    expect(screen.getByText('United States Dollar')).toBeInTheDocument()
    expect(screen.getByText('$1,234.56')).toBeInTheDocument()
    expect(await screen.findByText('Sam Ortiz')).toBeInTheDocument()
    expect(screen.getByTestId('owner-note')).toHaveTextContent('Only the owner can change these settings. Ask Sam Ortiz.')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    for (const id of ['account-save', 'hand-over', 'add-account']) expect(screen.queryByTestId(id)).not.toBeInTheDocument()
    expect(screen.queryByText('Clear account')).not.toBeInTheDocument()
    expect(screen.queryByText('Close account')).not.toBeInTheDocument()
    expect(server.calls(BILLING)).toHaveLength(0)
  })

  it('still says the owner decides when the people do not load', async () => {
    await renderSettings(ME_MEMBER, { [MEMBERS]: fail('No.', 500) })
    expect(screen.getByTestId('owner-note')).toHaveTextContent('Only the owner can change these settings.')
    expect(screen.getByTestId('owner-note')).not.toHaveTextContent('Ask')
  })
})

describe('AccountSettingsScreen as the owner', () => {
  it('starts with what is saved and has nothing to save', async () => {
    await renderSettings()
    expect(screen.getByLabelText('Business name')).toHaveValue('Hilltop Bakery')
    expect(screen.getByRole('button', { name: /Currency/ })).toHaveTextContent('United States Dollar')
    expect(screen.getByTestId('currency-sample')).toHaveTextContent('$1,234.56')
    expect(screen.getByTestId('account-save')).toBeDisabled()
    expect(await screen.findByText('jane@example.com')).toBeInTheDocument()
    expect(screen.getByText('Refund policy').closest('a')).toHaveAttribute('href', LINKS.refunds)
  })

  it('saves a new name with all four keys, reloads the person and says so', async () => {
    const { server, user } = await renderSettings(TEST_ME, accountRoutes({ ...TEST_ACCOUNT, name: 'Hilltop Bakery Co' }))
    await user.type(screen.getByLabelText('Business name'), ' Co ')
    expect(screen.getByTestId('account-save')).toBeEnabled()
    server.on({ 'GET /oauth/me': json({ ...TEST_ME, accounts: [{ ...TEST_ACCOUNT, name: 'Hilltop Bakery Co' }] }) })
    await user.click(screen.getByTestId('account-save'))

    expect(await screen.findByTestId('toast')).toHaveTextContent('Your account has been updated.')
    expect(server.calls(PUT)[0].body).toEqual({ name: 'Hilltop Bakery Co', locale: 'en-US', currency: 'USD', owner_id: 7 })
    expect(server.calls('GET /oauth/me')).toHaveLength(2)
    await waitFor(() => expect(screen.getByTestId('account-save')).toBeDisabled())
  })

  it('marks the business profile as old, so its form does not bring the old name back', async () => {
    const { client, user } = await renderSettings(TEST_ME, accountRoutes({ ...TEST_ACCOUNT, name: 'Hilltop Bakery Co' }))
    const key = ['account', TEST_ACCOUNT.id, 'business-profile']
    client.setQueryData(key, profileFixture())
    await user.type(screen.getByLabelText('Business name'), ' Co')
    await user.click(screen.getByTestId('account-save'))
    await screen.findByTestId('toast')
    expect(client.getQueryState(key)?.isInvalidated).toBe(true)
  })

  it('finds a currency by search, shows how money will look, and saves it with its number format', async () => {
    const { server, user } = await renderSettings(TEST_ME, accountRoutes({ ...TEST_ACCOUNT, currency: 'GBP', locale: 'en-GB' }))
    await user.click(screen.getByRole('button', { name: /Currency/ }))
    const picker = screen.getByTestId('picker')
    expect(within(picker).getAllByRole('radio')).toHaveLength(151)
    await user.type(within(picker).getByRole('searchbox'), 'sterl')
    expect(within(picker).getAllByRole('radio')).toHaveLength(1)
    await user.click(within(picker).getByRole('radio', { name: /Pound Sterling/ }))

    expect(screen.getByRole('button', { name: /Currency/ })).toHaveTextContent('Pound Sterling')
    expect(screen.getByTestId('currency-sample')).toHaveTextContent('£1,234.56')
    await user.click(screen.getByTestId('account-save'))
    await screen.findByTestId('toast')
    expect(server.calls(PUT)[0].body).toEqual({ name: 'Hilltop Bakery', locale: 'en-GB', currency: 'GBP', owner_id: 7 })
  })

  it('keeps the account’s own number format when its currency is picked again', async () => {
    const german: Me = { ...TEST_ME, accounts: [{ ...TEST_ACCOUNT, currency: 'EUR', locale: 'de-DE' }] }
    const { user } = await renderSettings(german)
    await user.click(screen.getByRole('button', { name: /Currency/ }))
    await user.click(within(screen.getByTestId('picker')).getByRole('radio', { name: /^Euro/ }))
    expect(screen.getByTestId('account-save')).toBeDisabled()

    await user.click(screen.getByRole('button', { name: /Currency/ }))
    await user.click(screen.getByTestId('picker-cancel'))
    expect(screen.getByRole('button', { name: /Currency/ })).toHaveTextContent('Euro')
  })

  it('refuses an empty name and one that is too long without asking the server', async () => {
    const { server, user } = await renderSettings()
    await user.clear(screen.getByLabelText('Business name'))
    await user.type(screen.getByLabelText('Business name'), '   ')
    await user.click(screen.getByTestId('account-save'))
    expect(screen.getByText('Account name can not be empty.')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Business name'), 'x'.repeat(51))
    expect(screen.queryByText('Account name can not be empty.')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('account-save'))
    expect(screen.getByText('The name is too long.')).toBeInTheDocument()
    expect(server.calls(PUT)).toHaveLength(0)
  })

  it('puts the server’s word about the name under the name, and anything else under the form', async () => {
    const { server, user } = await renderSettings(TEST_ME, { [PUT]: failFields({ name: 'The name field is required.' }) })
    await user.type(screen.getByLabelText('Business name'), '!')
    await user.click(screen.getByTestId('account-save'))
    expect(await screen.findByText('The name field is required.')).toBeInTheDocument()
    expect(screen.queryByTestId('form-error')).not.toBeInTheDocument()

    server.on({ [PUT]: fail('Something broke.', 500) })
    await user.click(screen.getByTestId('account-save'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('Something broke.')
    expect(screen.getByTestId('account-save')).toBeEnabled()
    expect(screen.queryByTestId('toast')).not.toBeInTheDocument()
  })

  it('offers the owner’s place to everyone else on the account', async () => {
    const { user } = await renderSettings()
    await user.click(await screen.findByTestId('hand-over'))
    const picker = screen.getByTestId('picker')
    expect(within(picker).getByRole('radio', { name: /Sam Ortiz/ })).toBeInTheDocument()
    expect(within(picker).getAllByRole('radio')).toHaveLength(1)
  })

  it('offers a retry when the people do not load', async () => {
    const { server, user } = await renderSettings(TEST_ME, { [USERS]: fail('The people are away.', 500) })
    expect(await screen.findByText('The people are away.')).toBeInTheDocument()
    expect(screen.queryByTestId('hand-over')).not.toBeInTheDocument()
    server.on({ [USERS]: json([JANE, SAM]) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('hand-over')).toBeInTheDocument()
  })

  it('asks for a name before adding another account', async () => {
    const { user } = await renderSettings()
    await user.click(screen.getByTestId('add-account'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Add account')
  })

  it('asks for the typed name before clearing', async () => {
    const { user } = await renderSettings()
    await user.click(screen.getByText('Clear account'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Clear Hilltop Bakery?')
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await within(screen.getByTestId('dialog')).findByRole('alert')).toHaveTextContent('Type “Hilltop Bakery” to go on.')
  })

  it('says what closing means for a paid subscription', async () => {
    const { user, client } = await renderSettings(TEST_ME, { [BILLING]: json(makeBilling(STRIPE_ACTIVE)) })
    await waitFor(() => expect(client.isFetching()).toBe(0))
    await user.click(screen.getByText('Close account'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Close Hilltop Bakery?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('You won’t be charged again.')
  })

  it('says nothing about money when the subscription did not load', async () => {
    const { user, client } = await renderSettings(TEST_ME, { [BILLING]: { status: 500 } })
    await waitFor(() => expect(client.isFetching()).toBe(0))
    await user.click(screen.getByText('Close account'))
    expect(screen.getByTestId('dialog-message')).not.toHaveTextContent('charged')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Type the name of the account to go on.')
  })
})
