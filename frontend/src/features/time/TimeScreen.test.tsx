//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../../test/render'
import { mockServer } from '../../test/server'
import { TimeScreen } from './TimeScreen'

describe('TimeScreen', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('has its headline, the day of today and the empty state, and asks the server for nothing', () => {
    vi.useFakeTimers({ now: new Date(2027, 0, 1, 9), toFake: ['Date'] })
    const server = mockServer()
    renderScreen(<TimeScreen />, { route: '/time' })
    expect(document.title).toBe('Skyclerk | Time')
    expect(screen.getByRole('heading', { level: 1, name: 'Time' })).toHaveTextContent('Every hour, accounted for.')
    expect(within(screen.getByRole('banner')).getByText('Fri, Jan 1')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('No time yet')
    expect(screen.getByText('The hours you track will show up here, day by day.')).toBeInTheDocument()
    expect(server.requests).toHaveLength(0)
  })

  it('has the two tabs with Timesheet marked', () => {
    renderScreen(<TimeScreen />, { route: '/time' })
    expect(screen.getByRole('link', { name: 'Timesheet' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Projects' })).not.toHaveAttribute('aria-current')
  })

  it('goes back to More, only where there is no sidebar', () => {
    renderScreen(<TimeScreen />, { route: '/time' })
    expect(screen.getByTestId('back')).toHaveAttribute('href', '/more')
    expect(screen.getByTestId('back')).toHaveClass('lg:hidden')
  })
})
