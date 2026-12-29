//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { fail, mockServer, page } from '../../test/server'
import { EntryHistory } from './EntryHistory'
import { API, rawActivity } from './testing'

describe('EntryHistory', () => {
  it('asks for the history of this entry only', async () => {
    const server = mockServer({ [`GET ${API}/activities`]: page([rawActivity(31)]) })
    renderScreen(<EntryHistory ledgerId={912} />)
    await screen.findByTestId('activity-31')
    expect(server.calls(`GET ${API}/activities`)[0].query).toMatchObject({ ledger_id: '912', limit: '100' })
  })

  it('lists what happened, latest first as the server sends it', async () => {
    mockServer({ [`GET ${API}/activities`]: page([rawActivity(32, { sub_action: 'update', created_at: '2026-12-15T09:00:00Z' }), rawActivity(31)]) })
    renderScreen(<EntryHistory ledgerId={912} />)
    expect(await screen.findByTestId('activity-32')).toHaveTextContent('Changed by Jane')
    expect(screen.getByTestId('activity-31')).toHaveTextContent('Added by Jane')
    expect(screen.getAllByTestId(/^activity-/).map((row) => row.getAttribute('data-testid'))).toEqual(['activity-32', 'activity-31'])
    expect(screen.getByRole('heading', { name: 'History' })).toBeInTheDocument()
  })

  it('says so while it loads', () => {
    mockServer({ [`GET ${API}/activities`]: () => new Promise(() => {}) })
    renderScreen(<EntryHistory ledgerId={912} />)
    expect(screen.getByText('Loading…')).toBeInTheDocument()
  })

  it('says so when nothing was recorded', async () => {
    mockServer({ [`GET ${API}/activities`]: page([]) })
    renderScreen(<EntryHistory ledgerId={912} />)
    expect(await screen.findByText('Nothing recorded for this entry.')).toBeInTheDocument()
  })

  it('shows why the history did not load and loads it at a second try', async () => {
    const server = mockServer({ [`GET ${API}/activities`]: fail('The server is having a bad day.', 500) })
    const { user } = renderScreen(<EntryHistory ledgerId={912} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('The server is having a bad day.')
    server.on({ [`GET ${API}/activities`]: page([rawActivity(31)]) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('activity-31')).toBeInTheDocument()
  })
})
