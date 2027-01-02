//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { TimeTabs } from './TimeTabs'

/** Says whether a link has the pen loop around it. */
function isCircled(name: string): boolean {
  return screen.getByRole('link', { name }).querySelector('[aria-hidden="true"]') !== null
}

describe('TimeTabs', () => {
  it('links to the timesheet and the projects', () => {
    renderScreen(<TimeTabs />, { route: '/time' })
    const links = within(screen.getByRole('navigation', { name: 'Time' })).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual(['Timesheet', 'Projects'])
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/time', '/projects'])
  })

  it.each([
    ['/time', 'Timesheet', 'Projects'],
    ['/projects', 'Projects', 'Timesheet'],
  ])('marks only the page that is open on %s', (route, open, other) => {
    renderScreen(<TimeTabs />, { route })
    expect(screen.getByRole('link', { name: open })).toHaveAttribute('aria-current', 'page')
    expect(isCircled(open)).toBe(true)
    expect(screen.getByRole('link', { name: other })).not.toHaveAttribute('aria-current')
    expect(isCircled(other)).toBe(false)
  })

  it('moves between the two', async () => {
    const { user, location } = renderScreen(<TimeTabs />, { route: '/time', routes: [{ path: '/projects', element: <TimeTabs /> }] })
    await user.click(screen.getByRole('link', { name: 'Projects' }))
    expect(location()).toBe('/projects')
    expect(screen.getByRole('link', { name: 'Projects' })).toHaveAttribute('aria-current', 'page')
    await user.click(screen.getByRole('link', { name: 'Timesheet' }))
    expect(location()).toBe('/time')
  })
})
