//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { OwnerOnlyNote, PaywallFeatures, PaywallQuestions, PlanHero, PlanRow } from './parts'

describe('PlanHero', () => {
  it('shows the yearly price, what it is for and the saving', () => {
    render(<PlanHero plan="Yearly">Cancel any time.</PlanHero>)
    expect(screen.getByRole('img', { name: '$60' })).toBeInTheDocument()
    expect(screen.getByText('A year · save 16%')).toBeInTheDocument()
    expect(screen.getByText('Cancel any time.')).toBeInTheDocument()
  })

  it('shows the monthly price with no saving and no empty line', () => {
    render(<PlanHero plan="Monthly" />)
    expect(screen.getByRole('img', { name: '$6' })).toBeInTheDocument()
    expect(screen.getByText('A month')).toBeInTheDocument()
    expect(screen.getByTestId('plan-hero').querySelectorAll('p')).toHaveLength(1)
  })
})

describe('PlanRow', () => {
  it('names the plan, its price and the better deal', () => {
    render(<PlanRow plan="Yearly" isOn onChoose={vi.fn()} />)
    const row = screen.getByRole('radio', { name: /Yearly/ })
    expect(row).toBeChecked()
    expect(row).toHaveTextContent('$60')
    expect(row).toHaveTextContent('a year')
    expect(row).toHaveTextContent('Best deal · save 16%')
  })

  it('shows a plan that is not chosen, and chooses it on a press', async () => {
    const onChoose = vi.fn()
    render(<PlanRow plan="Monthly" isOn={false} onChoose={onChoose} />)
    const row = screen.getByTestId('plan-Monthly')
    expect(row).not.toBeChecked()
    expect(row).toHaveTextContent('$6')
    expect(row).toHaveTextContent('a month')
    expect(row).not.toHaveTextContent('Best deal')
    await userEvent.setup().click(row)
    expect(onChoose).toHaveBeenCalledTimes(1)
  })

  it('never sends a form it stands in', () => {
    render(<PlanRow plan="Monthly" isOn={false} onChoose={vi.fn()} />)
    expect(screen.getByTestId('plan-Monthly')).toHaveAttribute('type', 'button')
  })
})

describe('PaywallFeatures', () => {
  it('lists what a subscription includes', () => {
    render(<PaywallFeatures />)
    expect(screen.getByRole('heading', { name: 'What you get' })).toBeInTheDocument()
    for (const line of ['Unlimited transactions', 'Unlimited contacts', 'Unlimited storage', '100 Snap!Clerks a month']) {
      expect(screen.getByText((_, node) => node?.tagName === 'SPAN' && node.textContent === line)).toBeInTheDocument()
    }
  })
})

describe('PaywallQuestions', () => {
  it('answers the questions people ask before paying', () => {
    render(<PaywallQuestions />)
    expect(screen.getByRole('heading', { name: 'Have questions? We have answers!' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Can I keep using the free account?' })).toBeInTheDocument()
    expect(screen.getByText(/After 15 days you need to move to the paid account/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'What if I change my mind?' })).toBeInTheDocument()
    expect(screen.getByText(/You can cancel any time/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Will you keep making updates/ })).toBeInTheDocument()
    expect(screen.getByText(/All upgrades are included in your subscription fee/)).toBeInTheDocument()
  })

  it('sends further questions to the support address', () => {
    render(<PaywallQuestions />)
    expect(screen.getByTestId('paywall-support')).toHaveAttribute('href', 'mailto:help@skyclerk.com')
    expect(screen.getByTestId('paywall-support')).toHaveTextContent('help@skyclerk.com')
  })
})

describe('OwnerOnlyNote', () => {
  it('says that only the owner of the named business can pay', () => {
    render(<OwnerOnlyNote business="Hilltop Bakery" />)
    expect(screen.getByTestId('owner-only')).toHaveTextContent('Only the owner of Hilltop Bakery can choose a plan and pay for it.')
    expect(screen.getByText('Only the owner can pay')).toBeInTheDocument()
  })
})
