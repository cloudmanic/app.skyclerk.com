//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen, waitFor } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../test/render'
import { mayLeaveForm, useLeaveGuard } from './useLeaveGuard'

/** A form with one field, a link away, and a Save that leaves by itself. A slow save ends with the event `saved`. */
function Form() {
  const [text, setText] = useState('')
  const navigate = useNavigate()
  const withoutAsking = useLeaveGuard(text !== '')
  useEffect(() => {
    /** Leaves, as a form does after its save. */
    const leave = () => withoutAsking(() => void navigate('/saved'))
    window.addEventListener('saved', leave)
    return () => window.removeEventListener('saved', leave)
  }, [navigate, withoutAsking])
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

  it.each([
    ['Keep editing', '/saved'],
    ['Leave', '/elsewhere'],
  ])('keeps the page under the question when a save ends, and goes on after "%s"', async (answer, address) => {
    const { user, location } = await renderForm()
    await user.type(screen.getByLabelText('Name'), 'Acme')
    await user.click(screen.getByRole('link', { name: 'Away' }))
    act(() => void window.dispatchEvent(new Event('saved')))
    expect(location()).toBe('/form')
    await user.click(screen.getByRole('button', { name: answer }))
    await waitFor(() => expect(location()).toBe(address))
    expect(screen.queryByTestId('dialog-title')).toBeNull()
  })

  it('does not move the page once the form is gone', async () => {
    let leave: (go: () => void) => void = () => {}
    /** Hands the way out to the test, as a save that is still running has it. */
    function Gone() {
      const withoutAsking = useLeaveGuard(false)
      useEffect(() => {
        leave = withoutAsking
      }, [withoutAsking])
      return null
    }
    const { router } = renderScreen(<Gone />, { route: '/form', signedIn: false })
    await act(() => router.navigate('/elsewhere'))
    const go = vi.fn()
    leave(go)
    expect(go).not.toHaveBeenCalled()
  })

  it('asks for any other way out too, and only while there are changes', async () => {
    const { user } = await renderForm()
    expect(await mayLeaveForm()).toBe(true)
    await user.type(screen.getByLabelText('Name'), 'Acme')
    let may: Promise<boolean> = Promise.resolve(true)
    act(() => {
      may = mayLeaveForm()
    })
    await user.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect(await may).toBe(false)
  })
})
