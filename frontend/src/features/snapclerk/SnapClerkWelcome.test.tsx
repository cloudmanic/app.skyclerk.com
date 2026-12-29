//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { APP_STORE_URL, GOOGLE_PLAY_URL, SnapClerkWelcome } from './SnapClerkWelcome'

describe('SnapClerkWelcome', () => {
  it('says what Snap!Clerk does', () => {
    renderScreen(<SnapClerkWelcome />)
    const welcome = within(screen.getByTestId('snapclerk-welcome'))
    expect(welcome.getByRole('heading', { name: 'Receipts in, bookkeeping done.' })).toBeInTheDocument()
    expect(welcome.getByText('Skip the typing. You snap, we file.')).toBeInTheDocument()
  })

  it('shows the three steps', () => {
    renderScreen(<SnapClerkWelcome />)
    expect(screen.getByText('Snap the receipt')).toBeInTheDocument()
    expect(screen.getByText('We read it')).toBeInTheDocument()
    expect(screen.getByText('It lands in your ledger')).toBeInTheDocument()
  })

  it('draws a receipt turning into an entry, as a picture only', () => {
    renderScreen(<SnapClerkWelcome />)
    expect(screen.getByTestId('drawn-receipt')).toBeInTheDocument()
    const entry = screen.getByText('Bluebird Coffee')
    expect(entry.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(screen.getByText('\u2212$14.75')).toHaveClass('text-out')
  })

  it('leads to both phone apps in a new tab', () => {
    renderScreen(<SnapClerkWelcome />)
    for (const [id, url] of [
      ['app-store', APP_STORE_URL],
      ['google-play', GOOGLE_PLAY_URL],
    ]) {
      const link = screen.getByTestId(id)
      expect(link).toHaveAttribute('href', url)
      expect(link).toHaveAttribute('target', '_blank')
      expect(link.getAttribute('rel')).toContain('noopener')
    }
  })
})
