//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../test/render'
import { useLeaveGuard } from './useLeaveGuard'

/** A form with one field, a link away, and a Save that leaves by itself. */
function Form() {
  const [text, setText] = useState('')
  const navigate = useNavigate()
  const withoutAsking = useLeaveGuard(text !== '')
  return (
    <>
      <input aria-label="Name" value={text} onChange={(event) => setText(event.target.value)} />
      <Link to="/elsewhere">Away</Link>
      <Link to="/form?tab=2">Same page</Link>
      <button type="button" onClick={() => withoutAsking(() => void navigate('/saved'))}>
        Save
      </button>
    </>
  )
}

/** Draws the form as the second page somebody opened. */
async function renderForm() {
  const rendered = renderScreen(<Form />, { route: '/form', signedIn: false })
  await act(() => rendered.router.navigate('/first'))
  await act(() => rendered.router.navigate('/form'))
  return rendered
}

/** Says whether the browser would ask before it closes the page. */
function asksOnClose(): boolean {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

describe('useLeaveGuard', () => {
  it('lets go without a question while nothing changed', async () => {
    const { user, location } = await renderForm()
    expect(asksOnClose()).toBe(false)
    await user.click(screen.getByRole('link', { name: 'Away' }))
    expect(location()).toBe('/elsewhere')
    expect(screen.queryByTestId('dialog-title')).toBeNull()
  })

  it('asks on a link, and stays or leaves as it is told', async () => {
    const { user, location } = await renderForm()
    await user.type(screen.getByLabelText('Name'), 'Acme')
    await user.click(screen.getByRole('link', { name: 'Away' }))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Leave without saving?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('What you filled in will be lost.')
    expect(location()).toBe('/form')
    await user.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect(location()).toBe('/form')
    expect(screen.getByLabelText('Name')).toHaveValue('Acme')

    await user.click(screen.getByRole('link', { name: 'Away' }))
    await user.click(screen.getByRole('button', { name: 'Leave' }))
    await waitFor(() => expect(location()).toBe('/elsewhere'))
  })

  it('asks on Back, also when Back was refused once before', async () => {
    const { user, router, location } = await renderForm()
    await user.type(screen.getByLabelText('Name'), 'Acme')
    await act(() => router.navigate(-1))
    await user.click(await screen.findByRole('button', { name: 'Keep editing' }))
    expect(location()).toBe('/form')
    await act(() => router.navigate(-1))
    await user.click(await screen.findByRole('button', { name: 'Leave' }))
    await waitFor(() => expect(location()).toBe('/first'))
  })

  it('makes the browser ask before the page is closed, and only while there are changes', async () => {
    const { user } = await renderForm()
    await user.type(screen.getByLabelText('Name'), 'A')
    expect(asksOnClose()).toBe(true)
    await user.clear(screen.getByLabelText('Name'))
    expect(asksOnClose()).toBe(false)
  })

  it('does not ask when only the query of the address changes', async () => {
    const { user, location } = await renderForm()
    await user.type(screen.getByLabelText('Name'), 'Acme')
    await user.click(screen.getByRole('link', { name: 'Same page' }))
    expect(location()).toBe('/form?tab=2')
    expect(screen.queryByTestId('dialog-title')).toBeNull()
  })

  it('does not ask for a navigation that is run through it', async () => {
    const { user, location } = await renderForm()
    await user.type(screen.getByLabelText('Name'), 'Acme')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(location()).toBe('/saved'))
    expect(screen.queryByTestId('dialog-title')).toBeNull()
  })
})
