//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { mockServer } from '../../test/server'
import { PublicInvoiceScreen } from './PublicInvoiceScreen'

describe('PublicInvoiceScreen', () => {
  it.each([true, false])('says that there is nothing to see and asks the server for nothing, signed in: %s', (signedIn) => {
    const server = mockServer()
    renderScreen(<PublicInvoiceScreen />, { route: '/i/abc', path: '/i/:token', signedIn })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Nothing to see yet.')
    expect(screen.getByRole('main')).toHaveTextContent('This link does not lead to an invoice.')
    expect(server.requests).toHaveLength(0)
  })

  it('names the browser tab without Skyclerk, and links nowhere', () => {
    renderScreen(<PublicInvoiceScreen />, { route: '/i/abc', path: '/i/:token', signedIn: false })
    expect(document.title).toBe('Invoice')
    expect(screen.queryByRole('link')).toBeNull()
  })
})
