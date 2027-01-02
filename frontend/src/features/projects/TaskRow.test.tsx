//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { taskFixture } from '../../api/testing'
import type { Task } from '../../api/types'
import { renderScreen } from '../../test/render'
import { fail, failFields, json, mockServer, type Handler } from '../../test/server'
import { LOST } from '../clients/testData'
import { at } from '../more/testData'
import { TaskRow } from './TaskRow'
import { addsTasks, ALL_TASKS, CREATE, PRINTING } from './testData'

interface Options {
  routes?: Record<string, Handler>
  tasks?: Task[]
  isDefault?: boolean
  startName?: string
  takesFocus?: boolean
  /** Whether the archived task is brought back when that is offered. */
  isRestored?: boolean
}

/** Draws the row with the functions of the screen around it, which write down what they hear. */
function renderRow({ routes = {}, tasks = ALL_TASKS, isDefault = true, startName, takesFocus, isRestored = false }: Options = {}) {
  const server = mockServer({ [CREATE]: addsTasks(), ...routes })
  const onAdded = vi.fn()
  const onClose = vi.fn()
  const onOfferRestore = vi.fn(async () => isRestored)
  const rendered = renderScreen(<TaskRow clientUuid="row-1" isDefault={isDefault} startName={startName} takesFocus={takesFocus} tasks={tasks} onAdded={onAdded} onOfferRestore={onOfferRestore} onClose={onClose} />)
  return { server, onAdded, onClose, onOfferRestore, ...rendered }
}

/** Returns the field for the name. */
const name = () => screen.getByRole('textbox', { name: 'Task name' })

/** Returns the field for the rate, which is on screen only while the task is billable. */
const rate = () => screen.getByRole('textbox', { name: 'Rate an hour' })

describe('TaskRow', () => {
  it('opens with the cursor in the name, billable and without a rate', () => {
    renderRow()
    expect(name()).toHaveFocus()
    expect(screen.getByRole('switch', { name: 'Billable' })).toBeChecked()
    expect(screen.getByText('Billable')).toBeInTheDocument()
    expect(rate()).toHaveValue('')
  })

  it('leaves the keyboard where it is when it is told to', () => {
    renderRow({ takesFocus: false })
    expect(document.body).toHaveFocus()
  })

  it('goes on behind what was typed already', async () => {
    const { user } = renderRow({ startName: 'Meet' })
    await user.keyboard('ings')
    expect(name()).toHaveValue('Meetings')
  })

  it.each([true, false])('adds the task with Enter to the list it is in (on new projects: %s)', async (isDefault) => {
    const { user, server, onAdded } = renderRow({ isDefault })
    await user.keyboard(' Site  visits {Enter}')
    await waitFor(() => expect(onAdded).toHaveBeenCalledOnce())
    expect(onAdded.mock.lastCall).toEqual([expect.objectContaining({ id: 50, name: 'Site visits' }), '', true])
    expect(server.calls(CREATE).map((call) => call.body)).toEqual([{ name: 'Site visits', billable_by_default: true, default_rate_cents: 0, is_default: isDefault, client_uuid: 'row-1' }])
  })

  it('adds from the rate with Enter, and with the button', async () => {
    const { user, server, onAdded } = renderRow()
    await user.keyboard('Copywriting')
    await user.type(rate(), '85{Enter}')
    await waitFor(() => expect(onAdded).toHaveBeenCalledOnce())
    await user.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(2))
    for (const call of server.calls(CREATE)) expect(call.body).toMatchObject({ default_rate_cents: 8500 })
  })

  it('asks for no rate when the task is not billable, and has it again when it is', async () => {
    const { user, server, onAdded } = renderRow()
    await user.keyboard('Copywriting')
    await user.type(rate(), '85')
    await user.click(screen.getByText('Billable'))
    expect(screen.queryByRole('textbox', { name: 'Rate an hour' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(onAdded).toHaveBeenCalledOnce())
    expect(server.calls(CREATE)[0].body).toMatchObject({ billable_by_default: false, default_rate_cents: 0 })
    await user.click(screen.getByRole('switch', { name: 'Billable' }))
    expect(rate()).toBeVisible()
    expect(rate()).toHaveValue('85.00')
  })

  it.each([
    ['{Enter}', 'Give the task a name.'],
    ['ADVICE{Enter}', 'You already have a task with this name.'],
  ])('checks %s without asking the server, and keeps the cursor in the name', async (typed, problem) => {
    const { user, server, onAdded } = renderRow()
    await user.keyboard(typed)
    expect(await screen.findByRole('alert')).toHaveTextContent(problem)
    expect(name()).toHaveFocus()
    expect(name()).toHaveAccessibleDescription(problem)
    expect(server.requests).toHaveLength(0)
    expect(onAdded).not.toHaveBeenCalled()
  })

  it('does not add with a rate it cannot read, and goes to it', async () => {
    const { user, server } = renderRow()
    await user.keyboard('Copywriting')
    await user.type(rate(), 'lots{Enter}')
    expect(rate()).toHaveFocus()
    expect(rate()).toBeInvalid()
    expect(server.requests).toHaveLength(0)
  })

  it('keeps everything after a refusal and shows the server its words', async () => {
    const { user, onAdded } = renderRow({ routes: { [CREATE]: failFields({ name: 'You already have a task with this name.' }) } })
    await user.keyboard('Copywriting')
    await user.type(rate(), '85{Enter}')
    expect(await screen.findByText('You already have a task with this name.')).toBeInTheDocument()
    expect(name()).toHaveValue('Copywriting')
    expect(name()).toHaveFocus()
    expect(rate()).toHaveValue('85.00')
    expect(onAdded).not.toHaveBeenCalled()
  })

  it('says what is wrong with the whole, such as too many tasks', async () => {
    const { user } = renderRow({ routes: { [CREATE]: fail('You have 500 tasks. Archive does not help.', 422) } })
    await user.keyboard('Copywriting{Enter}')
    expect(await screen.findByText('You have 500 tasks. Archive does not help.')).toBeInTheDocument()
    expect(name()).toHaveValue('Copywriting')
  })

  it('sends the same id again after a lost reply', async () => {
    const { user, server, onAdded } = renderRow({ routes: { [CREATE]: LOST } })
    await user.keyboard('Copywriting{Enter}')
    await screen.findByRole('alert')
    expect(name()).toHaveValue('Copywriting')
    server.on({ [CREATE]: addsTasks() })
    await user.keyboard('{Enter}')
    await waitFor(() => expect(onAdded).toHaveBeenCalledOnce())
    expect(server.calls(CREATE).map((call) => (call.body as Task).client_uuid)).toEqual(['row-1', 'row-1'])
  })

  it('does not take its own task for another one with the name, when the list has it after a lost reply', async () => {
    const { user, onAdded } = renderRow({ tasks: [...ALL_TASKS, taskFixture({ id: 60, name: 'Copywriting', client_uuid: 'row-1' })] })
    await user.keyboard('Copywriting{Enter}')
    await waitFor(() => expect(onAdded).toHaveBeenCalledOnce())
  })

  it('saves a correction that was made after a lost reply', async () => {
    const stored = taskFixture({ id: 60, name: 'Copywritng', default_rate_cents: 0, client_uuid: 'row-1' })
    const put = `PUT ${at('/tasks/60')}`
    const { user, server, onAdded } = renderRow({ routes: { [CREATE]: LOST, [put]: ({ body }) => json({ ...stored, ...(body as Task) }) } })
    await user.keyboard('Copywritng{Enter}')
    await screen.findByRole('alert')
    server.on({ [CREATE]: json(stored) })
    await user.keyboard('{Backspace}{Backspace}ing{Enter}')
    await waitFor(() => expect(onAdded).toHaveBeenCalledOnce())
    expect(server.calls(put).map((call) => call.body)).toEqual([{ name: 'Copywriting', billable_by_default: true, default_rate_cents: 0, is_default: true }])
    expect(onAdded.mock.lastCall?.[0]).toMatchObject({ id: 60, name: 'Copywriting' })
  })

  it('does not add twice, and hands on what was typed while it was adding', async () => {
    let answer: () => void = () => {}
    const { user, server, onAdded, onClose } = renderRow({ routes: { [CREATE]: ({ body }) => new Promise((resolve) => (answer = () => resolve({ status: 201, body: taskFixture({ ...(body as Task), id: 50 }) }))) } })
    await user.keyboard('Design work{Enter}{Enter}')
    await waitFor(() => expect(server.calls(CREATE)).toHaveLength(1))
    await user.keyboard('Meet')
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).not.toHaveBeenCalled()
    answer()
    await waitFor(() => expect(onAdded).toHaveBeenCalledOnce())
    expect(onAdded.mock.lastCall?.[1]).toBe('Meet')
    expect(server.calls(CREATE)).toHaveLength(1)
  })

  it('closes with Escape from any field and with Cancel', async () => {
    const { user, onClose } = renderRow()
    await user.keyboard('Copy{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    await user.click(rate())
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(2)
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(3)
  })

  it.each([
    [true, 1],
    [false, 0],
  ])('offers an archived task with the name, and closes only when it is back (%s)', async (isRestored, closes) => {
    const { user, server, onOfferRestore, onClose } = renderRow({ isRestored })
    await user.keyboard('printing{Enter}')
    await waitFor(() => expect(onOfferRestore).toHaveBeenCalledExactlyOnceWith(PRINTING))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(closes))
    expect(name()).toHaveValue('printing')
    expect(server.calls(CREATE)).toHaveLength(0)
  })
})
