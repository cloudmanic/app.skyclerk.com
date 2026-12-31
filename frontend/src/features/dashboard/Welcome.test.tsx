//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../../test/render'
import { FirstSteps, WelcomeHero } from './Welcome'

describe('WelcomeHero', () => {
  it('greets a new business', () => {
    renderScreen(<WelcomeHero />)
    expect(screen.getByTestId('dashboard-headline')).toHaveTextContent('Hello.')
    expect(screen.getByRole('heading', { name: 'Welcome to your new Skyclerk account!' })).toBeInTheDocument()
    expect(screen.getByText('your books are ready when you are')).toBeInTheDocument()
  })
})

describe('FirstSteps', () => {
  it('says how to start', () => {
    renderScreen(<FirstSteps />)
    expect(screen.getByRole('heading', { name: 'Start here' })).toBeInTheDocument()
    expect(screen.getByText('Let’s get started by adding some income or an expense.')).toBeInTheDocument()
    expect(screen.getByText('Or snap a receipt, and Snap!Clerk fills in the entry for you.')).toBeInTheDocument()
  })

  it('opens the editor for income', async () => {
    const addEntry = vi.fn()
    const { user } = renderScreen(<FirstSteps />, { shell: { addEntry } })
    await user.click(screen.getByRole('button', { name: 'Add income' }))
    expect(addEntry).toHaveBeenCalledExactlyOnceWith('income')
  })

  it('opens the editor for an expense', async () => {
    const addEntry = vi.fn()
    const { user } = renderScreen(<FirstSteps />, { shell: { addEntry } })
    await user.click(screen.getByRole('button', { name: 'Add expense' }))
    expect(addEntry).toHaveBeenCalledExactlyOnceWith('expense')
  })

  it('opens the sheet that takes a receipt', async () => {
    const snapReceipt = vi.fn()
    const { user } = renderScreen(<FirstSteps />, { shell: { snapReceipt } })
    await user.click(screen.getByRole('button', { name: 'Snap a receipt' }))
    expect(snapReceipt).toHaveBeenCalledOnce()
  })
})
