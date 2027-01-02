//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { TaskFields } from '../../api/tasks'
import type { Task } from '../../api/types'
import { renderScreen } from '../../test/render'
import { fail, failFields, json, mockServer, type Handler } from '../../test/server'
import { at } from '../more/testData'
import { TaskSheet } from './TaskSheet'
import { ALL_TASKS, CONSULTING, PRINTING, TRAVEL } from './testData'

const PUT = `PUT ${at('/tasks/31')}`
const ADD = `POST ${at('/tasks/31/add-to-projects')}`

/** The four fields of Consulting as they are stored. */
const STORED: TaskFields = { name: 'Consulting', billable_by_default: true, default_rate_cents: 12000, is_default: true }

interface Options {
  task?: Task
  routes?: Record<string, Handler>
  /** Whether the archived task is brought back when that is offered. */
  isRestored?: boolean
}

/** Opens the sheet of a task, with a server that stores what it is sent. */
function renderSheet({ task = CONSULTING, routes = {}, isRestored = false }: Options = {}) {
  const server = mockServer({
    [`PUT ${at(`/tasks/${task.id}`)}`]: ({ body }) => json({ ...task, ...(body as Task) }),
    [ADD]: json({ added: 2, restored: 1, unchanged: 5 }),
    ...routes,
  })
  const onStored = vi.fn()
  const onClose = vi.fn()
  const onOfferRestore = vi.fn(async () => isRestored)
  const rendered = renderScreen(<TaskSheet task={task} tasks={ALL_TASKS} onStored={onStored} onOfferRestore={onOfferRestore} onClose={onClose} />)
  return { server, onStored, onClose, onOfferRestore, ...rendered }
}

const name = () => screen.getByRole('textbox', { name: 'Name' })
const rate = () => screen.getByLabelText('Rate')
const billable = () => screen.getByRole('switch', { name: /Billable/ })
const save = () => screen.getByRole('button', { name: 'Save' })
const addToAll = () => screen.getByRole('button', { name: /Add to all active projects now/ })

describe('TaskSheet', () => {
  it('shows the task, and says that projects keep what they have', () => {
    renderSheet()
    expect(screen.getByRole('dialog', { name: 'Edit Consulting' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Consulting' })).toBeInTheDocument()
    expect(screen.getByText('On 5 projects')).toBeInTheDocument()
    expect(name()).toHaveValue('Consulting')
    expect(billable()).toBeChecked()
    expect(screen.getByText('Time on it costs the client money.')).toBeInTheDocument()
    expect(rate()).toHaveValue('120.00')
    expect(screen.getByText('an hour')).toBeInTheDocument()
    expect(screen.getByText('The rate is a start for projects that bill by task. Projects that have this task keep what they have.')).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: /Add to new projects/ })).toBeChecked()
    expect(screen.getByText('3 of your 8 projects do not have it yet')).toBeInTheDocument()
  })

  it('saves every field in one request, says so and closes', async () => {
    const { user, server, onStored, onClose } = renderSheet()
    await user.clear(name())
    await user.type(name(), ' Advice  for you ')
    await user.clear(rate())
    await user.click(screen.getByRole('switch', { name: /Add to new projects/ }))
    await user.click(save())
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(server.calls(PUT).map((call) => call.body)).toEqual([{ name: 'Advice for you', billable_by_default: true, default_rate_cents: 0, is_default: false }])
    expect(screen.getByTestId('toast')).toHaveTextContent('Saved.')
    expect(onStored).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'Advice for you', is_default: false }))
  })

  it('keeps the rate while Billable is off and on again', async () => {
    const { user, server, onClose } = renderSheet()
    await user.click(billable())
    expect(rate()).not.toBeVisible()
    await user.click(billable())
    expect(rate()).toBeVisible()
    expect(rate()).toHaveValue('120.00')
    await user.click(save())
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(server.calls(PUT)[0].body).toEqual(STORED)
  })

  it('saves no rate when Billable is off', async () => {
    const { user, server, onClose } = renderSheet()
    await user.click(billable())
    await user.click(save())
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(server.calls(PUT)[0].body).toEqual({ ...STORED, billable_by_default: false, default_rate_cents: 0 })
  })

  it('stays open after a refusal with the words under the field', async () => {
    const { user, onClose } = renderSheet({ routes: { [PUT]: failFields({ default_rate_cents: 'The rate must be between 0 and 1,000,000.00.' }) } })
    await user.click(save())
    expect(await screen.findByText('The rate must be between 0 and 1,000,000.00.')).toBeInTheDocument()
    expect(rate()).toHaveFocus()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('checks the name with the other tasks, not with itself', async () => {
    const { user, server } = renderSheet()
    await user.clear(name())
    await user.type(name(), 'travel{Enter}')
    expect(await screen.findByText('You already have a task with this name.')).toBeInTheDocument()
    expect(server.requests).toHaveLength(0)
    await user.clear(name())
    await user.type(name(), 'CONSULTING{Enter}')
    await waitFor(() => expect(server.calls(PUT)).toHaveLength(1))
  })

  it('offers the archived task that has the name, and then needs another name', async () => {
    const { user, server, onOfferRestore } = renderSheet({ isRestored: true })
    await user.clear(name())
    await user.type(name(), 'Printing{Enter}')
    await waitFor(() => expect(onOfferRestore).toHaveBeenCalledExactlyOnceWith(PRINTING))
    expect(await screen.findByText('You already have a task with this name.')).toBeInTheDocument()
    expect(server.requests).toHaveLength(0)
  })

  it('closes at once without changes, and asks first with them', async () => {
    const { user, onClose } = renderSheet()
    await user.click(screen.getByTestId('close'))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    await user.type(name(), '!')
    await user.keyboard('{Escape}')
    expect(await screen.findByTestId('dialog-title')).toHaveTextContent('Leave without saving?')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(name()).toHaveValue('Consulting!')
    await user.click(screen.getByTestId('close'))
    await user.click(await screen.findByTestId('dialog-confirm'))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2))
  })

  it('asks first for a rate that it cannot read too', async () => {
    const { user, onClose } = renderSheet()
    await user.clear(rate())
    await user.type(rate(), 'lots')
    await user.click(screen.getByTestId('close'))
    expect(await screen.findByTestId('dialog-title')).toHaveTextContent('Leave without saving?')
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('Add to all active projects now', () => {
  it('asks, says how many, and tells on how many it is now', async () => {
    const { user, server, onClose } = renderSheet()
    await user.click(addToAll())
    expect(await screen.findByTestId('dialog-title')).toHaveTextContent('Add Consulting to 3 projects?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('They get it with the billable setting and rate you see here. A project that had it before gets its old settings back.')
    expect(server.requests).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByTestId('toast')).toHaveTextContent('Added to 3 projects.')
    // Nothing was changed in the form, so nothing had to be saved.
    expect(server.calls(PUT)).toHaveLength(0)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('does nothing when the answer is no', async () => {
    const { user, server } = renderSheet()
    await user.click(addToAll())
    await user.click(await screen.findByTestId('dialog-cancel'))
    expect(server.requests).toHaveLength(0)
  })

  it('saves what is on screen first, and does not ask to save it again', async () => {
    const { user, server, onClose } = renderSheet()
    await user.clear(rate())
    await user.type(rate(), '150')
    await user.click(addToAll())
    await user.click(await screen.findByTestId('dialog-confirm'))
    await screen.findByTestId('toast')
    expect(server.requests.map((request) => `${request.method} ${request.path}`)).toEqual([PUT, ADD])
    expect(server.calls(PUT)[0].body).toEqual({ ...STORED, default_rate_cents: 15000 })
    await user.click(screen.getByTestId('close'))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
  })

  it('goes on no project when the changes cannot be saved', async () => {
    const { user, server } = renderSheet({ routes: { [PUT]: fail('That did not work.', 500) } })
    await user.type(name(), '!')
    await user.click(addToAll())
    await user.click(await screen.findByTestId('dialog-confirm'))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(server.calls(ADD)).toHaveLength(0)
  })

  it('has nothing to do when every project has the task', async () => {
    renderSheet({ task: { ...CONSULTING, active_project_count: 8, missing_project_count: 0 } })
    expect(addToAll()).toBeDisabled()
    expect(screen.getByText('All your projects have it')).toBeInTheDocument()
  })

  it('is not there without projects', () => {
    renderSheet({ task: { ...TRAVEL, active_project_count: 0, missing_project_count: 0 } })
    expect(screen.getByText('On no projects')).toBeInTheDocument()
    expect(screen.queryByText('Add to all active projects now')).not.toBeInTheDocument()
  })
})
