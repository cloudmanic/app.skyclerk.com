//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Member } from '../../api/members'
import { renderScreen } from '../../test/render'
import { fail, failFields, json, mockServer, type Handler, type SeenRequest } from '../../test/server'
import { PersonSheet } from './PersonSheet'
import { at, JANE_MEMBER, PRIYA_MEMBER, SAM_MEMBER } from './testData'

/** Opens the sheet of a person. `stored` is the person as the server has them, when that is not what the screen shows. */
function renderSheet(person: Member, { stored = person, reply }: { stored?: Member; reply?: Handler } = {}) {
  const PUT = `PUT ${at(`/members/${person.id}`)}`
  const server = mockServer({ [`GET ${at('/members')}`]: json([stored]), [PUT]: reply ?? ((request: SeenRequest) => json({ ...stored, ...(request.body as object) })) })
  const onClose = vi.fn()
  const rendered = renderScreen(<PersonSheet person={person} onClose={onClose} />)
  return { ...rendered, onClose, server, sent: () => server.calls(PUT).map((call) => call.body) }
}

describe('PersonSheet', () => {
  it('shows who it is about, their role and their rate', () => {
    renderSheet(SAM_MEMBER)
    expect(screen.getByRole('dialog', { name: 'Edit Sam Ortiz' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sam Ortiz')
    expect(screen.getByText('sam@example.com')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Admin' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Admin' })).toHaveFocus()
    expect(screen.getByLabelText('Hourly rate')).toHaveValue('80.00')
    expect(screen.getByLabelText('Hourly rate')).toHaveAccessibleDescription('an hour')
    expect(screen.getByText('A new rate counts for time tracked from now on.')).toBeInTheDocument()
    expect(screen.getByText('Some screens are not ready for members yet.')).toBeInTheDocument()
  })

  it('saves a role and a rate together, and keeps a cost rate that was never opened', async () => {
    const { user, sent, onClose } = renderSheet(PRIYA_MEMBER, { stored: { ...PRIYA_MEMBER, cost_rate_cents: 2500 } })
    await user.click(screen.getByRole('radio', { name: 'Admin' }))
    await user.type(screen.getByLabelText('Hourly rate'), '70')
    await user.click(screen.getByTestId('person-save'))
    expect(await screen.findByTestId('toast')).toHaveTextContent('Priya Shah has been saved.')
    expect(sent()).toEqual([{ role: 'admin', default_rate_cents: 7000, cost_rate_cents: 2500, archived: false }])
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('does not undo what somebody else changed while the sheet was open', async () => {
    const { user, sent } = renderSheet(SAM_MEMBER, { stored: { ...SAM_MEMBER, role: 'member', cost_rate_cents: 5000 } })
    const field = screen.getByLabelText('Hourly rate')
    await user.clear(field)
    await user.type(field, '85')
    await user.click(screen.getByTestId('person-save'))
    await screen.findByTestId('toast')
    expect(sent()).toEqual([{ role: 'member', default_rate_cents: 8500, cost_rate_cents: 5000, archived: false }])
  })

  it('shows no rate as an empty field, and saves an emptied field as no rate', async () => {
    renderSheet(PRIYA_MEMBER).unmount()
    const { user, sent } = renderSheet(SAM_MEMBER)
    await user.clear(screen.getByLabelText('Hourly rate'))
    await user.click(screen.getByTestId('person-save'))
    await screen.findByTestId('toast')
    expect(sent()).toEqual([{ role: 'admin', default_rate_cents: 0, cost_rate_cents: 4500, archived: false }])
  })

  it('has Costs closed without a cost rate, and opens it on a press', async () => {
    const { user, sent } = renderSheet(PRIYA_MEMBER)
    const costs = screen.getByRole('button', { name: 'Costs' })
    expect(costs).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByLabelText('Hourly rate')).toHaveValue('')
    expect(screen.getByLabelText('Cost rate')).not.toBeVisible()
    await user.click(costs)
    expect(costs).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByLabelText('Cost rate')).toBeVisible()
    expect(screen.getByText('What an hour of theirs costs you. Only used in profit reports.')).toBeVisible()
    await user.type(screen.getByLabelText('Cost rate'), '45.255')
    await user.click(screen.getByTestId('person-save'))
    await screen.findByTestId('toast')
    expect(sent()).toEqual([{ role: 'member', default_rate_cents: 0, cost_rate_cents: 4526, archived: false }])
  })

  it('has Costs open when a cost rate is set', () => {
    renderSheet(SAM_MEMBER)
    expect(screen.getByRole('button', { name: 'Costs' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByLabelText('Cost rate')).toHaveValue('45.00')
  })

  it.each([
    ['the owner', { ...SAM_MEMBER, role: 'owner' } as Member, 'Owner'],
    ['the signed-in person', { ...JANE_MEMBER, role: 'admin' } as Member, 'Admin'],
  ])('gives %s no choice of role, and sends the role they have', async (_who, person, word) => {
    const { user, sent } = renderSheet(person)
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    expect(screen.getByText('Role').nextElementSibling).toHaveTextContent(word)
    const field = screen.getByLabelText('Hourly rate')
    await user.clear(field)
    await user.type(field, '100')
    await user.click(screen.getByTestId('person-save'))
    await screen.findByTestId('toast')
    expect(sent()[0]).toMatchObject({ role: person.role, default_rate_cents: 10000 })
  })

  it('does not save a rate it cannot read, also one under a closed Costs', async () => {
    const { user, sent } = renderSheet(PRIYA_MEMBER)
    await user.type(screen.getByLabelText('Hourly rate'), '1.5k')
    await user.click(screen.getByTestId('person-save'))
    expect(screen.getByText('Type an amount, such as 1,200.')).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Hourly rate'))
    await user.click(screen.getByRole('button', { name: 'Costs' }))
    await user.type(screen.getByLabelText('Cost rate'), 'lots')
    await user.click(screen.getByRole('button', { name: 'Costs' }))
    expect(screen.getByLabelText('Cost rate')).not.toBeVisible()
    await user.click(screen.getByTestId('person-save'))
    expect(screen.getByLabelText('Cost rate')).toBeVisible()
    expect(screen.getByText('Type an amount, such as 1,200.')).toBeVisible()
    expect(sent()).toHaveLength(0)
  })

  it('shows the server’s word in its place and loses nothing that was typed', async () => {
    const LIMIT = 'The rate must be between 0 and 1,000,000.00.'
    const reply = failFields({ role: 'The role must be admin or member.', default_rate_cents: LIMIT, cost_rate_cents: LIMIT })
    const { user, onClose } = renderSheet(PRIYA_MEMBER, { reply })
    await user.click(screen.getByRole('radio', { name: 'Admin' }))
    await user.type(screen.getByLabelText('Hourly rate'), '2000000')
    await user.click(screen.getByTestId('person-save'))
    expect(await screen.findByText('The role must be admin or member.')).toBeInTheDocument()
    expect(screen.getByLabelText('Hourly rate')).toHaveAccessibleDescription(`an hour ${LIMIT}`)
    expect(screen.getByLabelText('Cost rate')).toHaveAccessibleDescription(`an hour ${LIMIT}`)
    expect(screen.getByLabelText('Cost rate')).toBeVisible()
    expect(screen.getByLabelText('Hourly rate')).toHaveValue('2,000,000.00')
    expect(screen.getByRole('radio', { name: 'Admin' })).toBeChecked()
    expect(screen.queryByTestId('form-error')).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()

    await user.type(screen.getByLabelText('Hourly rate'), '{Backspace}')
    expect(screen.getByLabelText('Hourly rate')).toHaveAccessibleDescription('an hour')
  })

  it('shows any other refusal above the button', async () => {
    const { user, onClose } = renderSheet(PRIYA_MEMBER, { reply: fail('Something broke.', 500) })
    await user.type(screen.getByLabelText('Hourly rate'), '70')
    await user.click(screen.getByTestId('person-save'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('Something broke.')
    expect(screen.getByLabelText('Hourly rate')).toHaveValue('70.00')
    expect(screen.getByTestId('person-save')).toBeEnabled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('stays open while it saves', async () => {
    let answer: (reply: ReturnType<typeof json>) => void = () => {}
    const { user, onClose } = renderSheet(PRIYA_MEMBER, { reply: () => new Promise((resolve) => (answer = resolve)) })
    await user.type(screen.getByLabelText('Hourly rate'), '70{Enter}')
    expect(screen.getByTestId('person-save')).toHaveAttribute('aria-busy', 'true')
    await user.keyboard('{Escape}')
    expect(onClose).not.toHaveBeenCalled()
    await waitFor(() => answer(json({ ...PRIYA_MEMBER, default_rate_cents: 7000 })))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })
})
