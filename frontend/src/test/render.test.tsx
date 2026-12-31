//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useQuery } from '@tanstack/react-query'
import { screen } from '@testing-library/react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { useShell } from '../app/shell-context'
import { useOverlay } from '../design/overlays'
import { useMoney } from '../lib/money'
import { getSession, isSignedIn } from '../lib/session'
import { renderScreen, signInForTest, TEST_ACCOUNT, TEST_ME } from './render'

/** A screen that shows what the router gave it, and can go elsewhere. */
function Probe() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const money = useMoney()
  return (
    <div>
      <p data-testid="id">{id ?? 'none'}</p>
      <p data-testid="tab">{params.get('tab') ?? 'none'}</p>
      <p data-testid="money">{money(1234.5)}</p>
      <Link to="/elsewhere?from=probe">Go elsewhere</Link>
      <button type="button" onClick={() => void navigate('/described')}>
        Go to the described screen
      </button>
    </div>
  )
}

describe('the test person', () => {
  it('owns the test business', () => {
    expect(TEST_ME.accounts).toEqual([TEST_ACCOUNT])
    expect(TEST_ACCOUNT.owner_id).toBe(TEST_ME.id)
  })
})

describe('signInForTest', () => {
  it('signs the test person in to the test business', () => {
    signInForTest()
    expect(isSignedIn()).toBe(true)
    expect(getSession()).toMatchObject({ token: 'test-token', userId: 7, accountId: 1 })
  })

  it('opens another business, or none', () => {
    signInForTest(2)
    expect(getSession().accountId).toBe(2)
  })

  it('does not last into the next test', () => {
    expect(isSignedIn()).toBe(false)
    expect(window.localStorage.length).toBe(0)
  })
})

describe('renderScreen', () => {
  it('draws the screen signed in, at the first address, with US dollars', () => {
    const { location } = renderScreen(<Probe />)
    expect(isSignedIn()).toBe(true)
    expect(location()).toBe('/')
    expect(screen.getByTestId('money').textContent).toBe('$1,234.50')
  })

  it('draws the screen signed out when asked', () => {
    renderScreen(<Probe />, { signedIn: false })
    expect(isSignedIn()).toBe(false)
  })

  it('starts at the address it is given, with its query', () => {
    const { location } = renderScreen(<Probe />, { route: '/ledger?tab=files' })
    expect(location()).toBe('/ledger?tab=files')
    expect(screen.getByTestId('tab')).toHaveTextContent('files')
  })

  it('mounts the screen on a pattern, so it can read the parts of its address', () => {
    renderScreen(<Probe />, { route: '/ledger/12?tab=files', path: '/ledger/:id' })
    expect(screen.getByTestId('id')).toHaveTextContent('12')
    expect(screen.getByTestId('tab')).toHaveTextContent('files')
  })

  it('shows the address a screen went to when the test did not describe it', async () => {
    const { user, location } = renderScreen(<Probe />)
    await user.click(screen.getByRole('link', { name: 'Go elsewhere' }))
    expect(screen.getByTestId('landed')).toHaveTextContent('/elsewhere?from=probe')
    expect(location()).toBe('/elsewhere?from=probe')
    expect(screen.queryByTestId('id')).toBeNull()
  })

  it('draws the other addresses a test describes', async () => {
    const { user, location } = renderScreen(<Probe />, { routes: [{ path: '/described', element: <p>The described screen</p> }] })
    await user.click(screen.getByRole('button', { name: 'Go to the described screen' }))
    expect(screen.getByText('The described screen')).toBeInTheDocument()
    expect(screen.queryByTestId('landed')).toBeNull()
    expect(location()).toBe('/described')
  })

  it('writes money the way the test asks', () => {
    renderScreen(<Probe />, { money: { currency: 'EUR', locale: 'de-DE' } })
    expect(screen.getByTestId('money').textContent).toBe('1.234,50\u00a0€')
  })

  it('gives the screen a frame that does nothing, with the actions a test wants to watch', async () => {
    const addEntry = vi.fn()
    /** A screen that asks the frame for two sheets. */
    function Asks() {
      const shell = useShell()
      return (
        <button
          type="button"
          onClick={() => {
            shell.snapReceipt()
            shell.addEntry('income')
          }}
        >
          Add
        </button>
      )
    }
    const { user } = renderScreen(<Asks />, { shell: { addEntry } })
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(addEntry).toHaveBeenCalledWith('income')
  })

  it('gives the screen the dialogs', async () => {
    /** A screen that says something in a toast. */
    function Says() {
      const { toast } = useOverlay()
      return (
        <button type="button" onClick={() => toast('Saved.')}>
          Save
        </button>
      )
    }
    const { user } = renderScreen(<Says />)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
  })

  it('gives the screen a data cache that does not retry, so a failure shows at once', async () => {
    const load = vi.fn().mockRejectedValue(new Error('Broken.'))
    /** A screen that loads something that fails. */
    function Loads() {
      const { isError } = useQuery({ queryKey: ['thing'], queryFn: load })
      return <p>{isError ? 'Failed' : 'Loading'}</p>
    }
    const { client } = renderScreen(<Loads />)
    expect(await screen.findByText('Failed')).toBeInTheDocument()
    expect(load).toHaveBeenCalledTimes(1)
    expect(client.getQueryState(['thing'])?.status).toBe('error')
  })

  it('gives every screen a cache of its own', () => {
    const first = renderScreen(<Probe />)
    first.client.setQueryData(['thing'], 1)
    first.unmount()
    const second = renderScreen(<Probe />)
    expect(second.client).not.toBe(first.client)
    expect(second.client.getQueryData(['thing'])).toBeUndefined()
  })

  it('hands back the router, so a test can move the app itself', async () => {
    const { router, location } = renderScreen(<Probe />, { route: '/ledger/1', path: '/ledger/:id' })
    await router.navigate('/ledger/2?tab=notes')
    expect(location()).toBe('/ledger/2?tab=notes')
    expect(await screen.findByText('2')).toBeInTheDocument()
  })
})
