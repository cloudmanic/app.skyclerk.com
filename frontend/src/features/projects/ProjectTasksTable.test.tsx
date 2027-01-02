//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { projectTaskFixture } from '../../api/testing'
import { fresh, renderPart, saved } from './formTesting'
import { chooseBillBy, chooseBudget, chooseType, inputOf, type ProjectDraft } from './projectDraft'
import { ProjectTasksTable } from './ProjectTasksTable'

/** Draws the tasks of a project. */
function draw(start: ProjectDraft, isLocked = false) {
  const onAdd = vi.fn()
  return { onAdd, ...renderPart(start, (form) => <ProjectTasksTable form={form} onAdd={onAdd} />, { isLocked }) }
}

/** The titles of the columns. */
const titles = () => screen.getAllByRole('columnheader').map((title) => title.textContent)

/** The row of a task. */
const row = (name: string) => within(screen.getByRole('checkbox', { name: new RegExp(`^${name}`) }).closest('tr') as HTMLElement)

/** A rate for each task and hours for each task. */
const both = (draft: ProjectDraft): ProjectDraft => ({ ...chooseBudget(chooseBillBy(draft, 'task'), 'hours'), covers: 'task' })

describe('ProjectTasksTable', () => {
  it('has a tick and a billable switch for each task, and no more than that', async () => {
    const { user, form } = draw(fresh())
    expect(titles()).toEqual(['Task', 'Billable'])
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    await user.click(row('Consulting').getByRole('switch', { name: 'Consulting is billable' }))
    await user.click(screen.getByRole('checkbox', { name: 'design' }))
    expect(row('design').queryByRole('switch')).toBeNull()
    expect(inputOf(form().draft).tasks).toEqual([{ task_id: 31, billable: false, rate_cents: 12000, budget_seconds: null, budget_cents: null }])
  })

  it('has a rate and hours in each row, and adds the hours up', async () => {
    const { user, form } = draw(both(fresh()))
    expect(titles()).toEqual(['Task', 'Billable', 'Rate an hour', 'Hours'])
    expect(screen.getByLabelText('Rate an hour for Consulting')).toHaveValue('120.00')
    expect(screen.getByLabelText('Rate an hour for design')).toHaveValue('95.00')
    expect(screen.getByLabelText('Hours for design')).toHaveAttribute('placeholder', 'none')
    expect(screen.getByRole('rowheader', { name: 'Total budget' }).closest('tr')).toHaveTextContent('0.00')
    await user.type(screen.getByLabelText('Hours for design'), '20')
    await user.type(screen.getByLabelText('Hours for Consulting'), '1:30')
    expect(screen.getByRole('rowheader', { name: 'Total budget' }).closest('tr')).toHaveTextContent('21.50')
    expect(inputOf(form().draft).tasks.map((task) => task.budget_seconds)).toEqual([5400, 72000])
  })

  it('writes hours with minutes for a business that does', () => {
    renderPart(saved({ budget_by: 'task_hours', tasks: [projectTaskFixture({ budget_seconds: 5400 })] }), (form) => <ProjectTasksTable form={form} onAdd={() => {}} />, { timeFormat: 'hhmm' })
    expect(screen.getByLabelText('Hours for Consulting')).toHaveValue('1:30')
    expect(screen.getByRole('rowheader', { name: 'Total budget' }).closest('tr')).toHaveTextContent('1:30')
  })

  it('goes row by row with Tab: the tick, the switch, the rate, the hours', async () => {
    const { user } = draw(both(fresh()))
    const stops: (string | null)[] = []
    for (let step = 0; step < 5; step++) {
      await user.tab()
      stops.push(document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.closest('label')?.textContent ?? null)
    }
    expect(stops).toEqual(['Consulting', 'Consulting is billable', 'Rate an hour for Consulting', 'Hours for Consulting', 'design'])
  })

  it('takes the rate away with the switch, and brings it back', async () => {
    const { user } = draw(both(fresh()))
    await user.clear(screen.getByLabelText('Rate an hour for Consulting'))
    await user.type(screen.getByLabelText('Rate an hour for Consulting'), '77')
    await user.click(screen.getByRole('switch', { name: 'Consulting is billable' }))
    expect(screen.queryByLabelText('Rate an hour for Consulting')).toBeNull()
    expect(row('Consulting').getByText('–')).toBeInTheDocument()
    await user.click(screen.getByRole('switch', { name: 'Consulting is billable' }))
    expect(screen.getByLabelText('Rate an hour for Consulting')).toHaveValue('77.00')
  })

  it('says that a blank rate is worth nothing', async () => {
    const { user } = draw(both(fresh()))
    expect(screen.queryByText(/worth nothing/)).toBeNull()
    await user.clear(screen.getByLabelText('Rate an hour for design'))
    expect(screen.getByText('Without a rate, these hours are worth nothing.')).toBeInTheDocument()
  })

  it('has amounts for billable tasks only', async () => {
    const { user } = draw({ ...chooseBudget(fresh(), 'money'), covers: 'task' })
    expect(titles()).toEqual(['Task', 'Billable', 'Amount'])
    await user.type(screen.getByLabelText('Amount for Consulting'), '500')
    await user.type(screen.getByLabelText('Amount for design'), '1000')
    expect(screen.getByRole('rowheader', { name: 'Total budget' }).closest('tr')).toHaveTextContent('$1,500.00')
    await user.click(screen.getByRole('switch', { name: 'design is billable' }))
    expect(screen.queryByLabelText('Amount for design')).toBeNull()
    expect(screen.getByRole('rowheader', { name: 'Total budget' }).closest('tr')).toHaveTextContent('$500.00')
  })

  it('has no switches on a project that is not billed', () => {
    draw(chooseType(fresh(), 'non_billable'))
    expect(titles()).toEqual(['Task'])
  })

  it('keeps an archived task ticked, and lets it go', async () => {
    const { user, form } = draw(saved({ tasks: [projectTaskFixture(), projectTaskFixture({ task_id: 35, name: 'Printing', is_active: false })], removed_tasks: [{ task_id: 99, name: 'Zines' }] }))
    const printing = screen.getByRole('checkbox', { name: 'Printing Archived' })
    expect(printing).toBeChecked()
    await user.click(printing)
    expect(inputOf(form().draft).tasks.map((task) => task.task_id)).toEqual([31])
    expect(printing).toBeEnabled()
    // This one was taken off the project before, and the server takes no archived task that is not there.
    expect(screen.getByRole('checkbox', { name: 'Zines Archived' })).toBeDisabled()
  })

  it('tells what the saved rate of a task was', async () => {
    const { user } = draw(saved({ bill_by: 'task' }))
    await user.clear(screen.getByLabelText('Rate an hour for Consulting'))
    await user.type(screen.getByLabelText('Rate an hour for Consulting'), '125')
    expect(screen.getByLabelText('Rate an hour for Consulting')).toHaveAccessibleDescription('Was $120.00')
  })

  it('shows what is wrong: about the list, and in a cell', () => {
    const { form } = draw(both(fresh()))
    act(() => form().refuse({ tasks: 'Pick at least one task.', 'task.32.rate': 'The rate must be between 0 and 1,000,000.00.' }))
    expect(screen.getAllByRole('alert')[0]).toHaveTextContent('Pick at least one task.')
    expect(screen.getByLabelText('Rate an hour for design')).toBeInvalid()
    expect(screen.getByLabelText('Rate an hour for Consulting')).toBeValid()
  })

  it('asks for another task', async () => {
    const { user, onAdd } = draw(fresh())
    await user.click(screen.getByRole('button', { name: 'Add a task' }))
    expect(onAdd).toHaveBeenCalledOnce()
  })

  it('can only be looked at when the project is archived', () => {
    draw(saved({ bill_by: 'task', budget_by: 'task_hours' }), true)
    for (const control of [...screen.getAllByRole('checkbox'), ...screen.getAllByRole('switch'), ...screen.getAllByRole('textbox')]) expect(control).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Add a task' })).toBeNull()
  })
})
