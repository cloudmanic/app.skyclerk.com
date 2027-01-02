//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { mockServer } from '../../test/server'
import { ProjectsScreen } from './ProjectsScreen'

describe('ProjectsScreen', () => {
  it('has its headline and the empty state, and asks the server for nothing', () => {
    const server = mockServer()
    renderScreen(<ProjectsScreen />, { route: '/projects' })
    expect(document.title).toBe('Skyclerk | Projects')
    expect(screen.getByRole('heading', { level: 1, name: 'Projects' })).toHaveTextContent('Every project, on the clock.')
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('No projects yet')
    expect(screen.getByText('Projects hold the work you do for a client.')).toBeInTheDocument()
    expect(server.requests).toHaveLength(0)
  })

  it('has the two tabs with Projects marked', () => {
    renderScreen(<ProjectsScreen />, { route: '/projects' })
    expect(screen.getByRole('link', { name: 'Projects' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Timesheet' })).not.toHaveAttribute('aria-current')
  })

  it('goes back to More, only where there is no sidebar', () => {
    renderScreen(<ProjectsScreen />, { route: '/projects' })
    expect(screen.getByTestId('back')).toHaveAttribute('href', '/more')
    expect(screen.getByTestId('back')).toHaveClass('lg:hidden')
  })
})
