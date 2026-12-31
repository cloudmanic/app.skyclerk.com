//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../test/render'
import { AddChooser } from './AddChooser'

/** Draws the sheet inside a frame whose actions the test can watch. */
function renderChooser() {
  const shell = { addEntry: vi.fn(), snapReceipt: vi.fn(), closeSheet: vi.fn() }
  return { ...renderScreen(<AddChooser />, { shell }), shell }
}

describe('AddChooser', () => {
  it('is a dialog that asks what happened and offers three answers and a way out', () => {
    renderChooser()
    const dialog = screen.getByRole('dialog', { name: 'What happened?' })
    expect(within(dialog).getByRole('heading', { name: 'What happened?' })).toBeInTheDocument()
    expect(within(dialog).getAllByRole('button').map((button) => button.textContent)).toEqual(['Add income', 'Add expense', 'Snap a receipt', 'Cancel'])
  })

  it('starts a new income entry', async () => {
    const { user, shell } = renderChooser()
    await user.click(screen.getByRole('button', { name: 'Add income' }))
    expect(shell.addEntry).toHaveBeenCalledWith('income')
    expect(shell.addEntry).toHaveBeenCalledTimes(1)
  })

  it('starts a new expense entry', async () => {
    const { user, shell } = renderChooser()
    await user.click(screen.getByTestId('add-expense'))
    expect(shell.addEntry).toHaveBeenCalledWith('expense')
  })

  it('opens the receipt sheet', async () => {
    const { user, shell } = renderChooser()
    await user.click(screen.getByRole('button', { name: 'Snap a receipt' }))
    expect(shell.snapReceipt).toHaveBeenCalledTimes(1)
    expect(shell.addEntry).not.toHaveBeenCalled()
  })

  it('closes on Cancel, on Escape and on a click beside it', async () => {
    const { user, shell } = renderChooser()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(shell.closeSheet).toHaveBeenCalledTimes(1)
    await user.keyboard('{Escape}')
    expect(shell.closeSheet).toHaveBeenCalledTimes(2)
    await user.click(screen.getByRole('dialog').previousElementSibling as HTMLElement)
    expect(shell.closeSheet).toHaveBeenCalledTimes(3)
  })

  it('can be answered from the keyboard', async () => {
    // The test browser lays nothing out and so calls every element hidden; the sheet only lets Tab stop on shown ones.
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (this: HTMLElement) {
      return this.parentElement
    })
    const { user, shell } = renderChooser()
    expect(screen.getByRole('button', { name: 'Add income' })).toHaveFocus()
    await user.tab()
    await user.keyboard('{Enter}')
    expect(shell.addEntry).toHaveBeenCalledWith('expense')
  })
})
