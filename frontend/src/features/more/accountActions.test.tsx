//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { useAccount } from '../../api/core'
import type { Me, User } from '../../api/types'
import { useOverlay } from '../../design/overlays'
import { ApiError } from '../../lib/api'
import { getSession } from '../../lib/session'
import { renderScreen, signInForTest, TEST_ACCOUNT, TEST_ME } from '../../test/render'
import { fail, json, mockServer, NO_CONTENT, type Handler } from '../../test/server'
import { explain, isSameName, saveAccount, useAddAccount, useClearAccount, useCloseAccount, useHandOver } from './accountActions'
import { accountRoutes, at, JANE, ME_TWO, meRoute, OTHER_ACCOUNT, SAM } from './testData'

/** A screen with one button for each action, so the actions can be used as a person would. */
function Harness({ people = [JANE, SAM], note = null }: { people?: User[]; note?: string | null }) {
  const { account } = useAccount()
  const overlay = useOverlay()
  const add = useAddAccount()
  const handOver = useHandOver()
  const clear = useClearAccount()
  const close = useCloseAccount()
  return (
    <>
      <p data-testid="open">{account?.name}</p>
      <button onClick={() => void add()}>add</button>
      <button onClick={() => void handOver(people)}>hand over</button>
      <button onClick={() => void clear()}>clear</button>
      <button onClick={() => void close(note)}>close</button>
      <button onClick={() => void explain(overlay, new ApiError(400, 'The server said no.'))}>explain</button>
    </>
  )
}

/** Draws the harness once the person has loaded. */
async function renderActions(me: Me = TEST_ME, routes: Record<string, Handler> = {}, props: { people?: User[]; note?: string | null } = {}) {
  const server = mockServer({ ...meRoute(me), ...routes })
  const rendered = renderScreen(<Harness {...props} />, { route: '/settings/account' })
  await waitFor(() => expect(screen.getByTestId('open')).toHaveTextContent('Hilltop Bakery'))
  return { server, ...rendered }
}

/** Types into the one field of the open dialog and presses its main button. */
async function answer(user: UserEvent, text: string) {
  const field = within(screen.getByTestId('dialog')).getByLabelText('Name')
  await user.clear(field)
  if (text) await user.type(field, text)
  await user.click(screen.getByTestId('dialog-confirm'))
}

describe('isSameName', () => {
  it('ignores case and the spaces around the name, and nothing else', () => {
    expect(isSameName('  hilltop BAKERY ', 'Hilltop Bakery')).toBe(true)
    expect(isSameName('Hilltop Baker', 'Hilltop Bakery')).toBe(false)
    expect(isSameName('', 'Hilltop Bakery')).toBe(false)
  })
})

describe('saveAccount', () => {
  const PUT = `PUT ${at('/account')}`
  const GET = `GET ${at('/account')}`
  const renamed = { ...TEST_ACCOUNT, name: 'Hilltop Bakery Co' }

  it('sends the change once, with every key the server needs', async () => {
    signInForTest()
    const server = mockServer(accountRoutes(renamed))
    await expect(saveAccount(TEST_ACCOUNT, { name: 'Hilltop Bakery Co' })).resolves.toEqual(renamed)
    expect(server.calls(PUT)).toHaveLength(1)
    expect(server.calls(PUT)[0].body).toEqual({ name: 'Hilltop Bakery Co', locale: 'en-US', currency: 'USD', owner_id: 7 })
  })

  it('passes the server’s refusal on', async () => {
    signInForTest()
    const server = mockServer({ [PUT]: fail('You must be the account owner.') })
    await expect(saveAccount(TEST_ACCOUNT, { name: 'X' })).rejects.toThrow('You must be the account owner.')
    expect(server.calls(PUT)).toHaveLength(1)
    expect(server.calls(GET)).toHaveLength(0)
  })
})

describe('explain', () => {
  it('shows what the server said in a dialog', async () => {
    const { user } = await renderActions()
    await user.click(screen.getByText('explain'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Oops!')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('The server said no.')
  })
})

describe('useAddAccount', () => {
  const NEW = `POST ${at('/account/new')}`
  const added = { id: 3, name: 'Side Gig', owner_id: 7, locale: 'en-US', currency: 'USD' }

  it('creates the account, opens it and goes to More', async () => {
    const { server, user, location } = await renderActions(TEST_ME, { [NEW]: json(added) })
    await user.click(screen.getByText('add'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Add account')
    await answer(user, ' Side Gig ')
    await waitFor(() => expect(location()).toBe('/more'))
    expect(server.calls(NEW)[0].body).toEqual({ name: 'Side Gig' })
    expect(getSession().accountId).toBe(3)
    expect(screen.getByTestId('toast')).toHaveTextContent('Side Gig is open.')
  })

  it('asks for a name and refuses one that is taken', async () => {
    const { server, user } = await renderActions()
    await user.click(screen.getByText('add'))
    await answer(user, '')
    expect(await within(screen.getByTestId('dialog')).findByRole('alert')).toHaveTextContent('Please enter an account name.')
    await answer(user, 'HILLTOP BAKERY')
    expect(await within(screen.getByTestId('dialog')).findByRole('alert')).toHaveTextContent('Account name is already in use.')
    expect(server.calls(NEW)).toHaveLength(0)
  })

  it('keeps the dialog open with the server’s reason', async () => {
    const { user } = await renderActions(TEST_ME, { [NEW]: fail('Account name is required.') })
    await user.click(screen.getByText('add'))
    await answer(user, 'Side Gig')
    expect(await within(screen.getByTestId('dialog')).findByRole('alert')).toHaveTextContent('Account name is required.')
    expect(getSession().accountId).toBe(1)
  })

  it('does nothing on Cancel', async () => {
    const { server, user, location } = await renderActions()
    await user.click(screen.getByText('add'))
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(server.calls(NEW)).toHaveLength(0)
    expect(location()).toBe('/settings/account')
  })
})

describe('useHandOver', () => {
  const PUT = `PUT ${at('/account')}`

  it('says so when there is nobody else', async () => {
    const { user } = await renderActions(TEST_ME, {}, { people: [JANE] })
    await user.click(screen.getByText('hand over'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Nobody to hand it to')
  })

  it('offers everyone but the owner, asks, and saves the whole account with the new owner', async () => {
    const { server, user, location } = await renderActions(TEST_ME, accountRoutes({ ...TEST_ACCOUNT, owner_id: 8 }))
    await user.click(screen.getByText('hand over'))
    const picker = screen.getByTestId('picker')
    expect(within(picker).queryByText('Jane Baker')).not.toBeInTheDocument()
    await user.click(within(picker).getByRole('radio', { name: /Sam Ortiz/ }))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Make Sam Ortiz the owner?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('You will not be able to access account or billing settings after this.')
    server.on({ 'GET /oauth/me': json({ ...TEST_ME, accounts: [{ ...TEST_ACCOUNT, owner_id: 8 }] }) })
    await user.click(screen.getByTestId('dialog-confirm'))

    await waitFor(() => expect(location()).toBe('/more'))
    expect(server.calls(PUT)[0].body).toEqual({ name: 'Hilltop Bakery', locale: 'en-US', currency: 'USD', owner_id: 8 })
    expect(server.calls('GET /oauth/me')).toHaveLength(2)
    expect(screen.getByTestId('toast')).toHaveTextContent('Sam Ortiz is the owner of this account.')
  })

  it('changes nothing when the picker or the question is cancelled', async () => {
    const { server, user } = await renderActions()
    await user.click(screen.getByText('hand over'))
    await user.click(screen.getByTestId('picker-cancel'))
    expect(screen.queryByTestId('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByText('hand over'))
    await user.click(screen.getByRole('radio', { name: /Sam Ortiz/ }))
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(server.calls(PUT)).toHaveLength(0)
  })

  it('explains a refusal and stays', async () => {
    const { user, location } = await renderActions(TEST_ME, { [PUT]: fail('Owner must be a user of this account.') })
    await user.click(screen.getByText('hand over'))
    await user.click(screen.getByRole('radio', { name: /Sam Ortiz/ }))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByText('Owner must be a user of this account.')).toBeInTheDocument()
    expect(location()).toBe('/settings/account')
  })
})

describe('useClearAccount', () => {
  const CLEAR = `POST ${at('/account/clear')}`

  it('refuses a wrong name without asking the server', async () => {
    const { server, user } = await renderActions(TEST_ME, { [CLEAR]: NO_CONTENT })
    await user.click(screen.getByText('clear'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Clear Hilltop Bakery?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('ALL DATA WILL BE LOST FOREVER')
    await answer(user, 'Hilltop')
    expect(await within(screen.getByTestId('dialog')).findByRole('alert')).toHaveTextContent('Type “Hilltop Bakery” to go on.')
    await answer(user, '')
    expect(await within(screen.getByTestId('dialog')).findByRole('alert')).toHaveTextContent('Type “Hilltop Bakery” to go on.')
    expect(server.calls(CLEAR)).toHaveLength(0)
  })

  it('clears once the name is typed, whatever its case', async () => {
    const { server, user } = await renderActions(TEST_ME, { [CLEAR]: NO_CONTENT })
    await user.click(screen.getByText('clear'))
    await answer(user, 'hilltop bakery ')
    expect(await screen.findByTestId('toast')).toHaveTextContent('The account is empty.')
    expect(server.calls(CLEAR)).toHaveLength(1)
    expect(getSession().accountId).toBe(1)
  })

  it('shows the server’s reason in the dialog, and does nothing on Cancel', async () => {
    const { server, user } = await renderActions(TEST_ME, { [CLEAR]: fail('Only the owner can do this.') })
    await user.click(screen.getByText('clear'))
    await answer(user, 'Hilltop Bakery')
    expect(await within(screen.getByTestId('dialog')).findByRole('alert')).toHaveTextContent('Only the owner can do this.')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(screen.queryByTestId('toast')).not.toBeInTheDocument()
    expect(server.calls(CLEAR)).toHaveLength(1)
  })
})

describe('useCloseAccount', () => {
  const DELETE = `POST ${at('/account/delete')}`

  it('refuses a wrong name without asking the server', async () => {
    const { server, user } = await renderActions(ME_TWO, { [DELETE]: json([OTHER_ACCOUNT]) })
    await user.click(screen.getByText('close'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Close Hilltop Bakery?')
    await answer(user, 'Second Shop')
    expect(await within(screen.getByTestId('dialog')).findByRole('alert')).toHaveTextContent('Type “Hilltop Bakery” to go on.')
    expect(server.calls(DELETE)).toHaveLength(0)
    expect(getSession().accountId).toBe(1)
  })

  it('says what closing means for the subscription when told', async () => {
    const { user } = await renderActions(ME_TWO, {}, { note: 'You won’t be charged again.' })
    await user.click(screen.getByText('close'))
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('You won’t be charged again.')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Type the name of the account to go on.')
  })

  it('opens an account that is left', async () => {
    const { server, user, location } = await renderActions(ME_TWO, { [DELETE]: json([OTHER_ACCOUNT]) })
    server.on({ 'GET /oauth/me': json({ ...TEST_ME, accounts: [OTHER_ACCOUNT] }) })
    await user.click(screen.getByText('close'))
    await answer(user, 'Hilltop Bakery')
    await waitFor(() => expect(location()).toBe('/more'))
    expect(getSession().accountId).toBe(2)
    expect(getSession().token).toBe('test-token')
    expect(server.calls(DELETE)).toHaveLength(1)
    expect(await screen.findByTestId('dialog-title')).toHaveTextContent('Account closed')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Hilltop Bakery and everything in it has been deleted.')
  })

  it('signs out when no account is left', async () => {
    const { user, location } = await renderActions(TEST_ME, { [DELETE]: json([]) })
    await user.click(screen.getByText('close'))
    await answer(user, 'Hilltop Bakery')
    await waitFor(() => expect(location()).toBe('/login'))
    expect(getSession().token).toBeNull()
    expect(await screen.findByTestId('dialog-title')).toHaveTextContent('Account closed')
  })

  it('shows the server’s reason in the dialog and stays', async () => {
    const { user, location } = await renderActions(TEST_ME, { [DELETE]: fail('Only the owner can do this.') })
    await user.click(screen.getByText('close'))
    await answer(user, 'Hilltop Bakery')
    expect(await within(screen.getByTestId('dialog')).findByRole('alert')).toHaveTextContent('Only the owner can do this.')
    expect(location()).toBe('/settings/account')
    expect(getSession().token).toBe('test-token')
  })
})
