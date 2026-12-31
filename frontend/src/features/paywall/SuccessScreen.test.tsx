//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { json, mockServer } from '../../test/server'
import { SuccessScreen } from './SuccessScreen'
import { ME_ROUTE, meWith } from './testing'

/** Draws the thank-you screen at an address. */
function renderSuccess(route = '/paywall/success') {
  mockServer({ [ME_ROUTE]: json(meWith()) })
  return renderScreen(<SuccessScreen />, { route })
}

describe('SuccessScreen', () => {
  it('thanks the person and leads into the app', async () => {
    renderSuccess()
    expect(await screen.findByTestId('success-note')).toHaveTextContent('Account updated')
    expect(screen.getByTestId('success-note')).toHaveTextContent('Thank you for continuing to use Skyclerk!')
    expect(screen.getByTestId('screen-title')).toHaveTextContent('Thank you!')
    expect(screen.getByTestId('success-home')).toHaveAttribute('href', '/')
    expect(screen.getByTestId('success-home')).toHaveTextContent('Go to my account')
    expect(screen.queryByTestId('success-settings')).not.toBeInTheDocument()
  })

  it('holds nobody up, so it offers no way to sign out or close the account', async () => {
    renderSuccess()
    await screen.findByTestId('success-note')
    expect(screen.queryByTestId('ways-out')).not.toBeInTheDocument()
  })

  it('leads back to the settings for someone who came from there', async () => {
    renderSuccess('/paywall/success?back=settings')
    expect(await screen.findByTestId('success-settings')).toHaveAttribute('href', '/settings/billing')
    expect(screen.getByTestId('success-settings')).toHaveTextContent('Back to settings')
    // The app itself stays one press away.
    expect(screen.getByTestId('success-home')).toHaveAttribute('href', '/')
    expect(screen.getByTestId('success-home')).toHaveTextContent('Go to my account')
  })

  it('ignores any other word for where the person came from', async () => {
    renderSuccess('/paywall/success?back=elsewhere')
    await screen.findByTestId('success-note')
    expect(screen.queryByTestId('success-settings')).not.toBeInTheDocument()
  })
})
