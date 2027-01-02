//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BudgetFields } from './BudgetFields'
import { fresh, renderPart, saved, SOLO, TEAM } from './formTesting'
import { chooseType, inputOf, type ProjectDraft } from './projectDraft'

/** Draws the budget of a project. */
function draw(start: ProjectDraft, isLocked = false) {
  const view = renderPart(start, (form) => <BudgetFields form={form} />, { isLocked })
  /** Chooses an answer in one of the two lists. */
  async function choose(list: 'Budget' | 'Covers', label: string) {
    await view.user.click(screen.getByRole('combobox', { name: list }))
    await view.user.click(screen.getByRole('option', { name: label }))
  }
  /** Returns the answers of one of the two lists. */
  async function answers(list: 'Budget' | 'Covers') {
    await view.user.click(screen.getByRole('combobox', { name: list }))
    const labels = within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)
    await view.user.keyboard('{Escape}')
    return labels
  }
  return { ...view, choose, answers }
}

/** Finds one of the switches. */
const toggle = (name: string) => screen.queryByRole('switch', { name })

describe('BudgetFields', () => {
  it('has one line while there is no budget', async () => {
    const { answers } = draw(fresh())
    expect(screen.getByRole('combobox', { name: 'Budget' })).toHaveTextContent('No budget')
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(await answers('Budget')).toEqual(['No budget', 'Hours', 'Money'])
  })

  it('takes hours for the whole project, with the email on', async () => {
    const { user, form, choose } = draw(fresh())
    await choose('Budget', 'Hours')
    expect(screen.getByText('Type 30, or 1:30 for an hour and a half.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Hours'), '1:30')
    await user.tab()
    expect(screen.getByLabelText('Hours')).toHaveValue('1.50')
    expect(toggle('Email me when it is nearly used up')).toBeChecked()
    expect(screen.getByLabelText('At')).toHaveValue('80')
    expect(inputOf(form().draft)).toMatchObject({ budget_by: 'project_hours', budget_seconds: 5400, budget_alert_enabled: true, budget_alert_percent: 80 })
  })

  it.each([
    ['later', 'Type a time such as 30, 1:30 or 90m.'],
    ['100001', 'This budget is too large.'],
  ])('says what is wrong with "%s"', async (typed, problem) => {
    const { user, choose } = draw(fresh())
    await choose('Budget', 'Hours')
    await user.type(screen.getByLabelText('Hours'), typed)
    await user.tab()
    expect(screen.getByRole('alert')).toHaveTextContent(problem)
  })

  it('takes money, and has no switch for time that nobody pays for', async () => {
    const { user, form, choose } = draw(fresh())
    await choose('Budget', 'Money')
    await user.type(screen.getByLabelText('Amount'), '6000')
    expect(toggle('Count non-billable time')).toBeNull()
    expect(inputOf(form().draft)).toMatchObject({ budget_by: 'project_fees', budget_cents: 600000 })
  })

  it('sends somebody who works alone to the tasks, and never to people', async () => {
    const { choose, answers, container } = draw(fresh(SOLO))
    await choose('Budget', 'Hours')
    expect(await answers('Covers')).toEqual(['The whole project', 'Each task'])
    await choose('Covers', 'Each task')
    expect(screen.getByText('Set the hours in the list of tasks.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Hours')).toBeNull()
    await choose('Budget', 'Money')
    expect(screen.getByText('Set the amounts in the list of tasks.')).toBeInTheDocument()
    expect(container).not.toHaveTextContent(/person|people/i)
  })

  it('offers hours for each person to a business with more people, and no money for them', async () => {
    const { form, choose, answers } = draw(fresh(TEAM))
    await choose('Budget', 'Hours')
    expect(await answers('Covers')).toEqual(['The whole project', 'Each task', 'Each person'])
    await choose('Covers', 'Each person')
    expect(screen.getByText('Set the hours in the list of people.')).toBeInTheDocument()
    expect(inputOf(form().draft).budget_by).toBe('person_hours')
    await choose('Budget', 'Money')
    expect(await answers('Covers')).toEqual(['The whole project', 'Each task'])
    expect(inputOf(form().draft).budget_by).toBe('project_fees')
  })

  it('can start over every month, which changes the words around it', async () => {
    const { user, form, choose } = draw(fresh())
    await choose('Budget', 'Hours')
    expect(screen.getByText('Once for each budget.')).toBeInTheDocument()
    await user.click(toggle('Start over every month') as HTMLElement)
    expect(screen.getByLabelText('Hours')).toHaveAccessibleDescription(/a month/)
    expect(screen.getByText('Once a month.')).toBeInTheDocument()
    await user.click(toggle('Count non-billable time') as HTMLElement)
    expect(inputOf(form().draft)).toMatchObject({ budget_is_monthly: true, budget_includes_non_billable: false })
  })

  it('takes a percentage from 1 to 100, and keeps it while the email is off', async () => {
    const { user, form, choose } = draw(fresh())
    await choose('Budget', 'Hours')
    await user.clear(screen.getByLabelText('At'))
    await user.type(screen.getByLabelText('At'), '101')
    await user.tab()
    expect(screen.getByRole('alert')).toHaveTextContent('Use a percentage from 1 to 100.')
    await user.clear(screen.getByLabelText('At'))
    await user.type(screen.getByLabelText('At'), '65')
    await user.click(toggle('Email me when it is nearly used up') as HTMLElement)
    expect(screen.queryByLabelText('At')).toBeNull()
    expect(inputOf(form().draft)).toMatchObject({ budget_alert_enabled: false, budget_alert_percent: 65 })
  })

  it('says why a budget in money went away, and does not offer it', async () => {
    const { form, choose, answers } = draw(fresh())
    await choose('Budget', 'Money')
    act(() => form().change((now) => chooseType(now, 'fixed_fee')))
    expect(screen.getByRole('combobox', { name: 'Budget' })).toHaveTextContent('No budget')
    expect(screen.getByText('Budgets in money need an hourly rate.')).toBeInTheDocument()
    expect(await answers('Budget')).toEqual(['No budget', 'Hours'])
    await choose('Budget', 'Hours')
    expect(screen.queryByText('Budgets in money need an hourly rate.')).toBeNull()
  })

  it('does not ask about non-billable time on a project that is not billed', async () => {
    const { choose } = draw(chooseType(fresh(), 'non_billable'))
    await choose('Budget', 'Hours')
    expect(toggle('Count non-billable time')).toBeNull()
  })

  it('shows the money of a fixed fee from another app', () => {
    draw(saved({ type: 'fixed_fee', bill_by: 'project', fee_cents: 450000, budget_by: 'project_fees' }))
    expect(screen.getByRole('combobox', { name: 'Budget' })).toHaveTextContent('Money')
    expect(screen.getByLabelText('Amount')).toHaveValue('')
    expect(screen.getByText('Blank means the fee.')).toBeInTheDocument()
  })

  it('shows what was found wrong with a choice', () => {
    const { form } = draw(saved({ budget_by: 'task_hours' }))
    act(() => void form().check())
    expect(screen.getByRole('alert')).toHaveTextContent('Give at least one of them a number, or choose No budget.')
  })

  it('can only be looked at when the project is archived', () => {
    draw(saved({ budget_by: 'project_hours', budget_seconds: 216000, budget_alert_enabled: true }), true)
    for (const control of [...screen.getAllByRole('switch'), ...screen.getAllByRole('combobox'), ...screen.getAllByRole('textbox')]) expect(control).toBeDisabled()
  })
})
