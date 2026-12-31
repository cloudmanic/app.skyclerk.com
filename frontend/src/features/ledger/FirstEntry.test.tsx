//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../../test/render'
import { FirstEntry } from './FirstEntry'

describe('FirstEntry', () => {
  it('says the books start here', () => {
    renderScreen(<FirstEntry />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Your booksstart here.')
    expect(screen.getByText('Page one')).toBeInTheDocument()
    expect(screen.getByTestId('first-entry')).toHaveTextContent('Every dollar in and out gets a line.')
  })

  it('opens the editor for income and for an expense', async () => {
    const addEntry = vi.fn()
    const { user } = renderScreen(<FirstEntry />, { shell: { addEntry } })
    await user.click(screen.getByRole('button', { name: 'Add income' }))
    await user.click(screen.getByRole('button', { name: 'Add expense' }))
    expect(addEntry.mock.calls).toEqual([['income'], ['expense']])
  })
})
