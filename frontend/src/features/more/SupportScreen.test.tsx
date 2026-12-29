//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { config } from '../../lib/config'
import { renderScreen } from '../../test/render'
import { mockServer } from '../../test/server'
import { LINKS } from './MoreScreen'
import { SupportScreen, supportMailto } from './SupportScreen'
import { meRoute } from './testData'

describe('supportMailto', () => {
  it('addresses support with a subject that names the account', () => {
    expect(supportMailto('Hilltop Bakery', '')).toBe(`mailto:${config.supportEmail}?subject=Help%20with%20Skyclerk%20(Hilltop%20Bakery)`)
    expect(supportMailto(undefined, '')).toBe(`mailto:${config.supportEmail}?subject=Help%20with%20Skyclerk`)
  })

  it('carries the message, safely written', () => {
    expect(supportMailto('A & B', ' Is 5% right?\nThanks ')).toBe(`mailto:${config.supportEmail}?subject=Help%20with%20Skyclerk%20(A%20%26%20B)&body=Is%205%25%20right%3F%0AThanks`)
  })
})

describe('SupportScreen', () => {
  it('offers a mail to support that names the account and carries what was typed', async () => {
    mockServer(meRoute())
    const { user } = renderScreen(<SupportScreen />, { route: '/support' })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('What can we help with?')
    const send = screen.getByTestId('support-email')
    await waitFor(() => expect(send).toHaveAttribute('href', supportMailto('Hilltop Bakery', '')))
    await user.type(screen.getByLabelText('Message'), 'The totals look off.')
    expect(send).toHaveAttribute('href', supportMailto('Hilltop Bakery', 'The totals look off.'))
    expect(screen.getByTestId('support-address')).toHaveAttribute('href', supportMailto('Hilltop Bakery', ''))
    expect(screen.getByTestId('support-address')).toHaveTextContent(config.supportEmail)
  })

  it('links to the help site, the terms and the other pages in a new tab', () => {
    mockServer(meRoute())
    renderScreen(<SupportScreen />, { route: '/support' })
    const pages: Record<string, string> = {
      'Help center': LINKS.help,
      'Terms of service': LINKS.terms,
      'Privacy policy': LINKS.privacy,
      'Refund policy': LINKS.refunds,
      Blog: LINKS.blog,
      Twitter: LINKS.twitter,
      Facebook: LINKS.facebook,
    }
    for (const [title, href] of Object.entries(pages)) {
      const link = screen.getByText(title).closest('a')
      expect(link).toHaveAttribute('href', href)
      expect(link).toHaveAttribute('target', '_blank')
    }
  })

  it('has no form that posts to the server', () => {
    const server = mockServer(meRoute())
    renderScreen(<SupportScreen />, { route: '/support' })
    expect(screen.queryByRole('button', { name: /send/i })).not.toBeInTheDocument()
    expect(server.requests.every((request) => request.method === 'GET')).toBe(true)
  })
})
