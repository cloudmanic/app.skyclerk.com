//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../../test/render'
import { AuthLayout } from './AuthLayout'

describe('AuthLayout', () => {
  it('shows the brand, the headline, the page and the buttons', () => {
    renderScreen(
      <AuthLayout title="Sign in" headline="Welcome back." bottom={<button type="submit">Go</button>}>
        <p>The form</p>
      </AuthLayout>,
      { route: '/login', signedIn: false },
    )
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Welcome back.')
    expect(screen.getByText('Skyclerk')).toBeInTheDocument()
    expect(screen.getByText('simple bookkeeping for small businesses')).toBeInTheDocument()
    expect(screen.getByText('The form')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Go' })).toBeInTheDocument()
    expect(screen.queryByTestId('back')).not.toBeInTheDocument()
    expect(document.title).toBe('Skyclerk | Sign in')
  })

  it('shows Back with its own word, and what a screen adds to the hero', () => {
    renderScreen(
      <AuthLayout title="Forgot password" headline="It happens." back="/login" backLabel="Sign in" hero={<p>More in the hero</p>}>
        <p>The form</p>
      </AuthLayout>,
      { route: '/forgot-password', signedIn: false },
    )
    expect(screen.getByTestId('back')).toHaveAttribute('href', '/login')
    expect(screen.getByTestId('back')).toHaveTextContent('Sign in')
    expect(screen.getByText('More in the hero')).toBeInTheDocument()
  })

  it('hands a sent form to the screen without reloading the page', async () => {
    const onSubmit = vi.fn()
    const { user } = renderScreen(
      <AuthLayout title="Sign in" headline="Welcome back." onSubmit={onSubmit} bottom={<button type="submit">Go</button>}>
        <input aria-label="Email" />
      </AuthLayout>,
      { route: '/login', signedIn: false },
    )
    await user.click(screen.getByRole('button', { name: 'Go' }))
    await user.type(screen.getByLabelText('Email'), 'a{Enter}')
    expect(onSubmit).toHaveBeenCalledTimes(2)
  })

  it('does nothing on a sent form when the screen has no use for it', async () => {
    const { user, location } = renderScreen(
      <AuthLayout title="Sign in" headline="Welcome back." bottom={<button type="submit">Go</button>}>
        <p>The form</p>
      </AuthLayout>,
      { route: '/login', signedIn: false },
    )
    await user.click(screen.getByRole('button', { name: 'Go' }))
    expect(location()).toBe('/login')
  })
})
