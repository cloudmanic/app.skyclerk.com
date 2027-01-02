//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { projectRowFixture, timeSettingsFixture } from '../../api/testing'
import type { ProjectRow } from '../../api/types'
import { renderScreen } from '../../test/render'
import { fail, json, mockServer, page, type Handler } from '../../test/server'
import { at } from '../more/testData'
import { ClientProjects } from './ClientProjects'

const PROJECTS = `GET ${at('/projects')}`
const SETTINGS = `GET ${at('/time-settings')}`
const GUIDE = projectRowFixture({ id: 31, name: 'Brand guide', type: 'fixed_fee', month_seconds: 40500, unbilled_cents: 120000 })
const SITE = projectRowFixture({ id: 32, name: 'Website refresh', code: 'WEB' })
const CARE = projectRowFixture({ id: 33, name: 'Care plan', type: 'non_billable', month_seconds: 3600 })
const OLD = projectRowFixture({ id: 34, name: 'Old logo', unbilled_cents: 5000 })

/** Draws the projects of client 12. */
function renderProjects(active: ProjectRow[], archived: ProjectRow[], settings: Handler = json(timeSettingsFixture({ time_format: 'decimal' }))) {
  const server = mockServer({ [SETTINGS]: settings, [PROJECTS]: (request) => page(request.query.status === 'archived' ? archived : active) })
  return { server, ...renderScreen(<ClientProjects clientId={12} />, { money: { currency: 'EUR', locale: 'de-DE' } }) }
}

describe('ClientProjects', () => {
  it('links to each project with its type, its hours and what can be billed, in the money of the business', async () => {
    const { server } = renderProjects([GUIDE, SITE, CARE], [])
    const guide = await screen.findByRole('link', { name: /Brand guide/ })
    expect(guide).toHaveAttribute('href', '/projects/31')
    expect(guide).toHaveTextContent('Fixed fee · 11.25 hours this month')
    expect(guide).toHaveTextContent('1.200,00 €')
    expect(screen.getByRole('link', { name: /Website refresh/ })).toHaveTextContent('WEB · Hourly · 0.00 hours this month')
    expect(screen.getByRole('link', { name: /Website refresh/ })).toHaveTextContent('0,00 €')
    const care = screen.getByRole('link', { name: /Care plan/ })
    expect(care).toHaveTextContent('Not billed')
    expect(care).not.toHaveTextContent('unbilled')
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
    expect(server.calls(PROJECTS).map((request) => request.query)).toEqual([
      { client_id: '12', status: 'active', limit: '500' },
      { client_id: '12', status: 'archived', limit: '500' },
    ])
  })

  it.each<[string, Handler]>([
    ['as the business writes them', json(timeSettingsFixture({ time_format: 'hhmm' }))],
    ['also when the settings do not load', fail('Busy.', 500)],
  ])('shows hours and minutes %s', async (_, settings) => {
    renderProjects([GUIDE], [], settings)
    expect(await screen.findByRole('link', { name: /Brand guide/ })).toHaveTextContent('Fixed fee · 11:15 hours this month')
  })

  it('opens the archived projects on request, without amounts', async () => {
    const { user } = renderProjects([GUIDE], [OLD])
    const button = await screen.findByRole('button', { name: '1 archived project' })
    expect(screen.queryByText('Old logo')).toBeNull()
    await user.click(button)
    const old = screen.getByRole('link', { name: /Old logo/ })
    expect(old).toHaveAttribute('href', '/projects/34')
    expect(old).not.toHaveTextContent('50,00')
    expect(within(old).getByText('Old logo')).toHaveClass('text-ink2')
  })

  it('says so when there is none', async () => {
    renderProjects([], [])
    expect(await screen.findByText('No projects yet')).toBeInTheDocument()
    expect(screen.getByText('A project holds the work, the rate and the hours.')).toBeInTheDocument()
  })

  it('shows one line when they did not load, and tries again', async () => {
    const server = mockServer({ [SETTINGS]: json(timeSettingsFixture()), [PROJECTS]: (request) => (request.query.status === 'archived' ? fail('Busy.', 500) : page([GUIDE])) })
    const { user } = renderScreen(<ClientProjects clientId={12} />)
    expect(await screen.findByText('These did not load.')).toBeInTheDocument()
    server.on({ [PROJECTS]: (request) => page(request.query.status === 'archived' ? [OLD] : [GUIDE]) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('link', { name: /Brand guide/ })).toBeInTheDocument()
    expect(server.calls(PROJECTS)).toHaveLength(3)
  })
})
