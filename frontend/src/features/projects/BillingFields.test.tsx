//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BillingFields } from './BillingFields'
import { fresh, renderPart, saved, SOLO, TEAM } from './formTesting'
import { inputOf, type ProjectDraft } from './projectDraft'

/** Draws the billing part of a project. */
function draw(start: ProjectDraft, { hasInvoices = false, isLocked = false } = {}) {
  return renderPart(start, (form) => (
    <BillingFields form={form} hasInvoices={hasInvoices}>
      <p>Older time</p>
    </BillingFields>
  ), { isLocked })
}

/** Finds one of the answers. */
const answer = (name: string) => screen.getByRole('radio', { name })

describe('BillingFields', () => {
  it('asks for one rate, and says nothing about people to somebody who works alone', async () => {
    const { user, form, container } = draw(fresh(SOLO))
    expect(answer('Hourly')).toBeChecked()
    expect(answer('One rate for the whole project')).toBeChecked()
    expect(screen.getByLabelText('Rate')).toHaveValue('95.00')
    expect(container).not.toHaveTextContent(/person|people/i)
    await user.clear(screen.getByLabelText('Rate'))
    expect(screen.getByLabelText('Rate')).toHaveAttribute('placeholder', '0.00')
    expect(screen.getByLabelText('Rate')).toHaveAccessibleDescription(/Without a rate, these hours are worth nothing\./)
    await user.type(screen.getByLabelText('Rate'), '110')
    expect(inputOf(form().draft)).toMatchObject({ bill_by: 'project', rate_cents: 11000 })
    // Nobody paid the rate that a new project starts with.
    expect(screen.queryByText(/Was/)).toBeNull()
  })

  it('offers a rate per person when there are more, and says where the rates are typed', async () => {
    const { user, form } = draw(fresh(TEAM))
    await user.click(answer('A rate per person'))
    expect(screen.getByText('Set each one in the list of people.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Rate')).toBeNull()
    await user.click(answer('A rate per task'))
    expect(screen.getByText('Set each one in the list of tasks.')).toBeInTheDocument()
    expect(screen.getByText('Each person can cost a different amount.')).toBeInTheDocument()
    expect(inputOf(form().draft)).toMatchObject({ bill_by: 'task', rate_cents: 9500 })
  })

  it('asks for a fee, which can wait, and brings the rate back after that', async () => {
    const { user, form } = draw(fresh())
    await user.click(answer('Fixed fee'))
    expect(screen.getByRole('heading', { name: 'Fee' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Rate' })).toBeNull()
    expect(screen.getByText('You can fill this in later.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Fee'), '4,500')
    expect(screen.queryByText('You can fill this in later.')).toBeNull()
    expect(inputOf(form().draft)).toMatchObject({ type: 'fixed_fee', bill_by: 'none', fee_cents: 450000, rate_cents: 9500 })
    await user.click(answer('Hourly'))
    expect(screen.getByLabelText('Rate')).toHaveValue('95.00')
  })

  it('has its own words for a fee that is no amount', async () => {
    const { user } = draw(fresh())
    await user.click(answer('Fixed fee'))
    await user.type(screen.getByLabelText('Fee'), 'a lot')
    await user.tab()
    expect(screen.getByRole('alert')).toHaveTextContent('The fee is not a valid amount.')
  })

  it('asks nothing more for a project that is not billed', async () => {
    const { user } = draw(fresh())
    await user.click(answer('Not billed'))
    expect(screen.getAllByRole('radio')).toHaveLength(3)
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getByText('Older time')).toBeInTheDocument()
  })

  it('tells what the saved rate was while there is another one', async () => {
    const { user } = draw(saved())
    await user.clear(screen.getByLabelText('Rate'))
    expect(screen.getByLabelText('Rate')).toHaveAccessibleDescription(/Was \$95\.00\. Without a rate, these hours are worth nothing\./)
    await user.type(screen.getByLabelText('Rate'), '105')
    expect(screen.getByText('Was $95.00. New time uses the new rate.')).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Rate'))
    await user.type(screen.getByLabelText('Rate'), '95')
    expect(screen.queryByText(/Was/)).toBeNull()
  })

  it('says a rate is out of its limits while it is typed', async () => {
    const { user } = draw(fresh())
    await user.clear(screen.getByLabelText('Rate'))
    await user.type(screen.getByLabelText('Rate'), '-5')
    expect(screen.getByRole('alert')).toHaveTextContent('The rate must be between 0 and 1,000,000.00.')
  })

  it('chooses nothing for an hourly project without a rate', async () => {
    const { user, form } = draw(saved({ bill_by: 'none' }))
    expect(answer('One rate for the whole project')).not.toBeChecked()
    expect(screen.getByText('This project has no rate yet.')).toBeInTheDocument()
    await user.click(answer('One rate for the whole project'))
    expect(screen.queryByText('This project has no rate yet.')).toBeNull()
    expect(inputOf(form().draft).bill_by).toBe('project')
  })

  it('does not let a project with invoices become free, and says why', () => {
    draw(saved(), { hasInvoices: true })
    expect(answer('Not billed')).toBeDisabled()
    expect(answer('Fixed fee')).toBeEnabled()
    expect(screen.getByText('This project has invoices, so it cannot change to Not billed.')).toBeInTheDocument()
  })

  it('shows what the server said about a choice', () => {
    const { form } = draw(fresh())
    act(() => form().refuse({ type: 'Choose another type.', billBy: 'Choose another rate.' }))
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual(['Choose another type.', 'Choose another rate.'])
  })

  it('can only be looked at when the project is archived', () => {
    draw(saved(), { isLocked: true })
    for (const radio of screen.getAllByRole('radio')) expect(radio).toBeDisabled()
    expect(screen.getByLabelText('Rate')).toBeDisabled()
  })
})
