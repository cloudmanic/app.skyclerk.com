//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fresh, renderPart, saved, TEAM } from './formTesting'
import { chooseBillBy, chooseBudget, inputOf, type ProjectDraft } from './projectDraft'
import { ProjectPeopleTable } from './ProjectPeopleTable'

/** Draws the people of a project. */
function draw(start: ProjectDraft, isLocked = false) {
  return renderPart(start, (form) => <ProjectPeopleTable form={form} />, { isLocked })
}

/** The titles of the columns. */
const titles = () => screen.getAllByRole('columnheader').map((title) => title.textContent)

const byPerson = chooseBillBy(fresh(TEAM), 'person')
const perPerson: ProjectDraft = { ...chooseBudget(fresh(TEAM), 'hours'), covers: 'person' }

describe('ProjectPeopleTable', () => {
  it('is there only when a person has a rate or hours', () => {
    draw(fresh(TEAM))
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByText('People')).toBeNull()
  })

  it('shows the own rate of each person as pale text, until another one is typed', async () => {
    const { user, form } = draw(byPerson)
    expect(titles()).toEqual(['Person', 'Rate an hour'])
    expect(screen.getByText('Jane Baker (you)')).toBeInTheDocument()
    const sam = screen.getByLabelText('Rate an hour for Sam Ortiz')
    expect(sam).toHaveValue('')
    expect(sam).toHaveAttribute('placeholder', '80.00')
    expect(screen.getByLabelText('Rate an hour for Priya Shah')).toHaveAttribute('placeholder', '0.00')
    expect(screen.getByText(/A pale rate is the person's own\. Type over it to use another one here\./)).toBeInTheDocument()
    expect(inputOf(form().draft).members).toEqual([])
    await user.type(sam, '75')
    expect(inputOf(form().draft).members).toEqual([{ user_id: 8, rate_cents: 7500, budget_seconds: null }])
    await user.clear(sam)
    expect(inputOf(form().draft).members).toEqual([])
  })

  it('says that somebody without a rate works for nothing', async () => {
    const { user } = draw(byPerson)
    expect(screen.getByText(/Without a rate, these hours are worth nothing\./)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Rate an hour for Priya Shah'), '60')
    expect(screen.queryByText(/worth nothing/)).toBeNull()
  })

  it('has hours for each person, and adds them up', async () => {
    const { user, form } = draw(perPerson)
    expect(titles()).toEqual(['Person', 'Hours'])
    expect(screen.queryByText(/pale rate/)).toBeNull()
    await user.type(screen.getByLabelText('Hours for Jane Baker'), '40')
    await user.type(screen.getByLabelText('Hours for Sam Ortiz'), '0')
    expect(screen.getByRole('rowheader', { name: 'Total budget' }).closest('tr')).toHaveTextContent('40.00')
    expect(inputOf(form().draft).members).toEqual([
      { user_id: 7, rate_cents: null, budget_seconds: 144000 },
      { user_id: 8, rate_cents: null, budget_seconds: 0 },
    ])
  })

  it('writes hours with minutes for a business that does', () => {
    const stored = saved({ budget_by: 'person_hours', members: [{ user_id: 8, name: 'Sam Ortiz', rate_cents: null, budget_seconds: 5400 }] }, TEAM)
    renderPart(stored, (form) => <ProjectPeopleTable form={form} />, { timeFormat: 'hhmm' })
    expect(screen.getByLabelText('Hours for Sam Ortiz')).toHaveValue('1:30')
    expect(screen.getByRole('rowheader', { name: 'Total budget' }).closest('tr')).toHaveTextContent('1:30')
  })

  it('has both when both are asked for', () => {
    draw({ ...chooseBillBy(perPerson, 'person') })
    expect(titles()).toEqual(['Person', 'Rate an hour', 'Hours'])
  })

  it('lists somebody who left the business, whose own rate nobody here knows', () => {
    draw(saved({ bill_by: 'person', budget_by: 'person_hours', members: [{ user_id: 10, name: 'Lee Moss', rate_cents: null, budget_seconds: 3600 }] }))
    expect(screen.getByText('Lee Moss')).toBeInTheDocument()
    expect(screen.getByText('Archived')).toBeInTheDocument()
    expect(screen.getByLabelText('Rate an hour for Lee Moss')).toHaveAttribute('placeholder', 'own rate')
  })

  it('tells what the rate was before', async () => {
    const { user } = draw(saved({ bill_by: 'person' }, TEAM))
    await user.type(screen.getByLabelText('Rate an hour for Sam Ortiz'), '75')
    expect(screen.getByLabelText('Rate an hour for Sam Ortiz')).toHaveAccessibleDescription('Was $80.00')
  })

  it('can only be looked at when the project is archived', () => {
    draw(saved({ bill_by: 'person', budget_by: 'person_hours' }, TEAM), true)
    for (const field of screen.getAllByRole('textbox')) expect(field).toBeDisabled()
  })
})
