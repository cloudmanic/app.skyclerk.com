//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { TimeParts } from './TimeParts'

/** Draws the parts. */
function draw() {
  return renderScreen(<TimeParts />, { route: '/parts', signedIn: false })
}

describe('TimeParts', () => {
  it('moves the day of every part together', async () => {
    const { user } = draw()
    await user.click(screen.getByRole('button', { name: 'Next day' }))
    expect(screen.getByRole('heading', { name: 'Thursday, Dec 31' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Tuesday, December 29, 7:15' }))
    expect(screen.getByRole('heading', { name: 'Tuesday, Dec 29' })).toBeInTheDocument()
  })

  it('shows what the time fields report, in both formats', async () => {
    const { user } = draw()
    await user.clear(screen.getAllByLabelText('Time')[0])
    await user.type(screen.getAllByLabelText('Time')[0], '90m')
    expect(screen.getByTestId('seconds')).toHaveTextContent('"time":5400')
    await user.click(screen.getByRole('tab', { name: '1.50' }))
    expect(screen.getAllByLabelText('Time')[0]).toHaveValue('1.50')
  })

  it('stops the clock and starts it again', async () => {
    const { user } = draw()
    await user.click(screen.getByRole('button', { name: 'Stop' }))
    expect(screen.getAllByRole('timer', { name: /^1:24:/ })).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'Start' }))
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
  })

  it('has the same document on the screen and for the printer', () => {
    draw()
    const printed = document.querySelector<HTMLElement>('body > [data-print-sheet]')
    expect(printed).not.toBeNull()
    expect(within(printed as HTMLElement).getByText('Discount (10%)')).toBeInTheDocument()
    expect(screen.getAllByText('Discount (10%)')).toHaveLength(2)
  })
})
