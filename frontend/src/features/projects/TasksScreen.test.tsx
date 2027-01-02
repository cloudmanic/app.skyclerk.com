//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Member } from '../../api/members'
import type { Me, Task } from '../../api/types'
import { TEST_ME, renderScreen } from '../../test/render'
import { fail, failFields, json, mockServer, NO_CONTENT, type Handler, type Reply } from '../../test/server'
import { LOST } from '../clients/testData'
import { at, JANE_MEMBER, ME_MEMBER, meRoute, SAM_OWNS } from '../more/testData'
import { TasksScreen } from './TasksScreen'
import { addsTasks, ALL_TASKS, CONSULTING, CREATE, DESIGN, PRINTING, TASKS, TRAVEL } from './testData'

interface Options {
  tasks?: Task[]
  me?: Me
  people?: Member[]
  routes?: Record<string, Handler>
}

/**
 * Draws the screen with a server that keeps the tasks: what is added, saved, archived, restored or deleted is in the
 * next list.
 */
function renderTasks({ tasks = ALL_TASKS, me = TEST_ME, people = [JANE_MEMBER], routes = {} }: Options = {}) {
  let stored = [...tasks]
  /** Stores a changed task and answers with it. */
  const change = (id: number, part: Partial<Task>): Reply => {
    stored = stored.map((task) => (task.id === id ? { ...task, ...part } : task))
    return json(stored.find((task) => task.id === id))
  }
  const create = addsTasks() as (request: unknown) => Reply
  const perTask = Object.fromEntries(
    tasks.flatMap(({ id }): Array<[string, Handler]> => [
      [`PUT ${at(`/tasks/${id}`)}`, ({ body }) => change(id, body as Partial<Task>)],
      [`POST ${at(`/tasks/${id}/archive`)}`, () => change(id, { archived_at: '2027-01-01T12:00:00Z' })],
      [`POST ${at(`/tasks/${id}/restore`)}`, () => change(id, { archived_at: null })],
      [
        `DELETE ${at(`/tasks/${id}`)}`,
        () => {
          stored = stored.filter((task) => task.id !== id)
          return NO_CONTENT
        },
      ],
    ]),
  )
  const server = mockServer({
    ...meRoute(me),
    [`GET ${at('/members')}`]: json(people),
    [TASKS]: () => json(stored),
    [CREATE]: (request) => {
      const reply = create(request)
      stored = [...stored, reply.body as Task]
      return reply
    },
    ...perTask,
    ...routes,
  })
  return { server, ...renderScreen(<TasksScreen />, { route: '/settings/tasks' }) }
}

/** Draws the screen and waits for the lists. */
async function renderLists(options: Options = {}) {
  const rendered = renderTasks(options)
  await screen.findByRole('table', { name: 'Added to new projects' })
  return rendered
}

/** Returns what each row of a list says, without its titles and without the row that adds a task. */
function rowsOf(list: string): string[][] {
  return within(screen.getByRole('table', { name: list }))
    .getAllByRole('row')
    .slice(1, -1)
    .map((row) => [...row.children].slice(0, 3).map((cell) => cell.textContent ?? ''))
}

/** Returns the names down a list. */
const namesIn = (list: string) => rowsOf(list).map(([name]) => name)

/** Opens the menu of a task and presses one of its items. */
async function choose(user: UserEvent, task: string, item: string) {
  await user.click(screen.getByRole('button', { name: `More for ${task}` }))
  await user.click(screen.getByRole('menuitem', { name: item }))
}

/** Answers the question on screen with yes, after a check of its title. */
async function agree(user: UserEvent, title: string) {
  expect(await screen.findByTestId('dialog-title')).toHaveTextContent(title)
  await user.click(screen.getByTestId('dialog-confirm'))
}

/** Gives the test a window as wide as a computer's, or as narrow as a phone's. */
function setWide(isWide: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({ matches: isWide, media: query, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList)
}

const FIRST = 'Added to new projects'
const OTHER = 'Other tasks'

beforeEach(() => setWide(true))

describe('the lists of tasks', () => {
  it('shows each task in its list with its billing and its rate', async () => {
    const { server } = await renderLists()
    expect(server.calls(TASKS)[0].query).toEqual({ status: 'all', limit: '500' })
    expect(screen.getByText('What do you do all day?')).toBeInTheDocument()
    expect(screen.getByText('Every hour you track goes on a task. Projects start with the first list.')).toBeInTheDocument()
    expect(screen.getByText('4 tasks')).toBeInTheDocument()
    expect(rowsOf(FIRST)).toEqual([
      ['Consulting', 'Billable', '$120.00'],
      ['design', 'Billable', 'No rate'],
    ])
    expect(rowsOf(OTHER)).toEqual([
      ['Advice', 'Billable', '$95.50'],
      ['Travel', 'Non-billable', ''],
    ])
    expect(screen.getByRole('heading', { name: FIRST }).parentElement).toHaveTextContent('Added to new projects2')
  })

  it('puts the billing under the name on a phone, and in the name of the row', async () => {
    setWide(false)
    await renderLists()
    expect(rowsOf(FIRST)[0][0]).toBe('ConsultingBillable')
    expect(screen.getByRole('button', { name: 'Edit Travel, non-billable' })).toBeInTheDocument()
  })

  it('keeps archived tasks under a row that opens', async () => {
    const { user } = await renderLists()
    expect(screen.queryByText('Printing')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /1 archived task/ }))
    expect(screen.getByText('Printing')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'More for Printing' }))
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Delete'])
  })

  it('has no such row when nothing is archived', async () => {
    await renderLists({ tasks: [CONSULTING] })
    expect(screen.queryByText(/archived task/)).not.toBeInTheDocument()
    expect(screen.getByText('1 task')).toBeInTheDocument()
  })

  it('says that it loads, and offers to try again when that fails', async () => {
    const { user, server } = renderTasks({ routes: { [TASKS]: fail('no', 500) } })
    expect(screen.getByText('Loading your tasks…')).toBeInTheDocument()
    expect(await screen.findByText('We could not load your tasks. Please try again.')).toBeInTheDocument()
    server.on({ [TASKS]: json([CONSULTING]) })
    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByRole('table', { name: FIRST })).toBeInTheDocument()
  })

  it('is not for a member, and asks for no tasks then', async () => {
    const { server } = renderTasks({ me: ME_MEMBER, people: SAM_OWNS })
    expect(await screen.findByText('For the owner and admins')).toBeInTheDocument()
    expect(server.calls(TASKS)).toHaveLength(0)
  })

  it('invites to add the first task, and shows the archived ones then too', async () => {
    const { user, server } = renderTasks({ tasks: [PRINTING] })
    expect(await screen.findByText('No tasks yet')).toBeInTheDocument()
    expect(screen.getByText('Add what you do for clients, such as Design or Meetings.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /1 archived task/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add a task' }))
    await user.keyboard('{Escape}')
    expect(screen.getByRole('button', { name: 'Add a task' })).toHaveFocus()
    await user.keyboard('{Enter}Meetings{Enter}')
    await waitFor(() => expect(namesIn(FIRST)).toEqual(['Meetings']))
    expect(server.calls(CREATE)[0].body).toMatchObject({ is_default: true })
  })
})

describe('adding tasks', () => {
  it('takes three in a row from the keyboard, each in its place', async () => {
    const { user, server } = await renderLists()
    screen.getByTestId('task-add-other').focus()
    await user.keyboard('{Enter}')
    for (const name of ['Meetings', 'Bookkeeping', 'Workshops']) {
      await user.keyboard(`${name}{Enter}`)
      await waitFor(() => expect(namesIn(OTHER)).toContain(name))
      expect(screen.getByText(`${name} has been added.`)).toHaveAttribute('aria-live', 'polite')
      await waitFor(() => expect(screen.getByRole('textbox', { name: 'Task name' })).toHaveValue(''))
      expect(screen.getByRole('textbox', { name: 'Task name' })).toHaveFocus()
    }
    expect(namesIn(OTHER)).toEqual(['Advice', 'Bookkeeping', 'Meetings', 'Travel', 'Workshops'])
    expect(server.calls(CREATE).map((call) => (call.body as Task).is_default)).toEqual([false, false, false])
    expect(new Set(server.calls(CREATE).map((call) => (call.body as Task).client_uuid)).size).toBe(3)
    expect(screen.queryByTestId('toast')).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.getByTestId('task-add-other')).toHaveFocus()
  })

  it('has one open row at a time', async () => {
    const { user } = await renderLists()
    await user.click(screen.getByTestId('task-add-default'))
    await user.click(screen.getByTestId('task-add-other'))
    expect(screen.getAllByRole('textbox', { name: 'Task name' })).toHaveLength(1)
    expect(screen.getByTestId('task-add-default')).toBeInTheDocument()
  })

  it('keeps the row after a refusal and loads the list, which was out of date', async () => {
    const { user, server } = await renderLists({ routes: { [CREATE]: failFields({ name: 'You already have a task with this name.' }) } })
    await user.click(screen.getByTestId('task-add-default'))
    await user.keyboard('Meetings{Enter}')
    expect(await screen.findByText('You already have a task with this name.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Task name' })).toHaveValue('Meetings')
    await waitFor(() => expect(server.calls(TASKS)).toHaveLength(2))
  })

  it('sends the same id again when the task was stored but the reply was lost', async () => {
    const create = addsTasks() as (request: unknown) => Reply
    const { user, server } = await renderLists()
    server.on({
      [CREATE]: (request) => {
        server.on({ [TASKS]: json([...ALL_TASKS, create(request).body]) })
        throw new Error('The connection is gone.')
      },
    })
    await user.click(screen.getByTestId('task-add-default'))
    await user.keyboard('Meetings{Enter}')
    await screen.findByRole('alert')
    // The list has the task by now, and it is no other task that took the name.
    await waitFor(() => expect(namesIn(FIRST)).toContain('Meetings'))
    await user.keyboard('{Enter}')
    await waitFor(() => expect(server.calls(CREATE)).toHaveLength(2))
    const [first, second] = server.calls(CREATE).map((call) => (call.body as Task).client_uuid)
    expect(second).toBe(first)
  })

  /** Lets a test answer the request that adds a task when it wants to. */
  function slowCreate(): { route: Handler; answer: (reply?: Reply) => void } {
    const create = addsTasks() as (request: unknown) => Reply
    let resolve: (reply: Reply) => void = () => {}
    let added: Reply = {}
    return {
      route: (request) => {
        added = create(request)
        return new Promise((done) => (resolve = done))
      },
      answer: (reply) => resolve(reply ?? added),
    }
  }

  it('leaves the keyboard in a sheet that was opened while a task was being added', async () => {
    const { route, answer } = slowCreate()
    const { user } = await renderLists({ routes: { [CREATE]: route } })
    await user.click(screen.getByTestId('task-add-default'))
    await user.keyboard('Meetings{Enter}')
    await user.click(screen.getByRole('button', { name: 'Edit Consulting' }))
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus()
    answer()
    await waitFor(() => expect(screen.getByText('Meetings has been added.')).toBeInTheDocument())
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus()
  })

  it('leaves a row that was opened in the other list while a task was being added', async () => {
    const { route, answer } = slowCreate()
    const { user } = await renderLists({ routes: { [CREATE]: route } })
    await user.click(screen.getByTestId('task-add-default'))
    await user.keyboard('Meetings{Enter}')
    await user.click(screen.getByTestId('task-add-other'))
    await user.keyboard('Work')
    answer()
    await screen.findByText('Meetings has been added.')
    await user.keyboard('shops')
    expect(screen.getByRole('textbox', { name: 'Task name' })).toHaveValue('Workshops')
    expect(screen.getByTestId('task-add-default')).toBeInTheDocument()
  })

  it('says it when a task was refused whose row is gone', async () => {
    const { route, answer } = slowCreate()
    const { user } = await renderLists({ routes: { [CREATE]: route } })
    await user.click(screen.getByTestId('task-add-default'))
    await user.keyboard('Meetings{Enter}')
    await user.click(screen.getByTestId('task-add-other'))
    answer(failFields({ name: 'You already have a task with this name.' }))
    expect(await screen.findByTestId('dialog-title')).toHaveTextContent('Meetings was not added')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('You already have a task with this name.')
  })

  it('offers to bring back the archived task that has the name, and closes the row then', async () => {
    const { user, server } = await renderLists()
    await user.click(screen.getByTestId('task-add-default'))
    await user.keyboard('PRINTING{Enter}')
    expect(await screen.findByTestId('dialog-message')).toHaveTextContent('It is archived. Bring it back with its history?')
    expect(screen.getByRole('button', { name: 'Restore it' })).toBeInTheDocument()
    await agree(user, 'You had a task called Printing')
    await waitFor(() => expect(namesIn(FIRST)).toEqual(['Consulting', 'design', 'Printing']))
    expect(screen.getByTestId('toast')).toHaveTextContent('Printing is back.')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('task-add-default')).toHaveFocus())
    expect(server.calls(CREATE)).toHaveLength(0)
  })

  it('leaves the row as it was when the archived task stays where it is', async () => {
    const { user } = await renderLists()
    await user.click(screen.getByTestId('task-add-default'))
    await user.keyboard('Printing{Enter}')
    await user.click(await screen.findByTestId('dialog-cancel'))
    expect(screen.getByRole('textbox', { name: 'Task name' })).toHaveValue('Printing')
    expect(screen.getByRole('textbox', { name: 'Task name' })).toHaveFocus()
  })
})

describe('changing a task', () => {
  it('opens the sheet from the row and from the menu, and shows what was saved', async () => {
    const { user } = await renderLists()
    await choose(user, 'Consulting', 'Edit')
    expect(screen.getByRole('dialog', { name: 'Edit Consulting' })).toBeInTheDocument()
    await user.click(screen.getByTestId('close'))
    await user.click(screen.getByRole('button', { name: 'Edit Consulting' }))
    const name = screen.getByRole('textbox', { name: 'Name' })
    await user.clear(name)
    await user.type(name, 'Zoning{Enter}')
    await waitFor(() => expect(namesIn(FIRST)).toEqual(['design', 'Zoning']))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('moves the task to the other list and keeps the keyboard on it', async () => {
    const { user } = await renderLists()
    await user.click(screen.getByRole('button', { name: 'Edit Consulting' }))
    await user.click(screen.getByRole('switch', { name: /Add to new projects/ }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(namesIn(OTHER)).toEqual(['Advice', 'Consulting', 'Travel']))
    await waitFor(() => expect(screen.getByRole('button', { name: 'More for Consulting' })).toHaveFocus())
  })

  it('counts again after the task went on all projects', async () => {
    const { user, server } = await renderLists({ routes: { [`POST ${at('/tasks/31/add-to-projects')}`]: json({ added: 3, restored: 0, unchanged: 5 }) } })
    await user.click(screen.getByRole('button', { name: 'Edit Consulting' }))
    server.on({ [TASKS]: json([{ ...CONSULTING, active_project_count: 8, missing_project_count: 0 }]) })
    await user.click(screen.getByRole('button', { name: /Add to all active projects now/ }))
    await agree(user, 'Add Consulting to 3 projects?')
    expect(await screen.findByText('All your projects have it')).toBeInTheDocument()
    expect(screen.getByText('On 8 projects')).toBeInTheDocument()
  })
})

describe('archiving and restoring', () => {
  it('asks, moves the task under the archived ones, and gives the keyboard to the next row', async () => {
    const { user, client } = await renderLists()
    client.setQueryData(['account', 1, 'projects', 'list'], [])
    await choose(user, 'Consulting', 'Archive')
    expect(await screen.findByTestId('dialog-message')).toHaveTextContent('Nobody can track time on it any more. Hours already tracked stay.')
    await agree(user, 'Archive Consulting?')
    expect(await screen.findByText('Consulting has been archived.')).toBeInTheDocument()
    await waitFor(() => expect(namesIn(FIRST)).toEqual(['design']))
    expect(screen.getByRole('button', { name: /2 archived tasks/ })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'More for design' })).toHaveFocus())
    expect(client.getQueryState(['account', 1, 'projects', 'list'])?.isInvalidated).toBe(true)
    await choose(user, 'design', 'Archive')
    await agree(user, 'Archive design?')
    await waitFor(() => expect(screen.getByTestId('task-add-default')).toHaveFocus())
  })

  it('names whose timer is in the way', async () => {
    const timers = [{ time_entry_id: 9, user: { id: 7, name: 'Jane Baker' }, date: '2027-01-01' }]
    const { user } = await renderLists({ routes: { [`POST ${at('/tasks/31/archive')}`]: { status: 409, body: { error: 'A timer is running.', code: 'timer_running', details: { timers } } } } })
    await choose(user, 'Consulting', 'Archive')
    await agree(user, 'Archive Consulting?')
    await waitFor(() => expect(screen.getByTestId('dialog-title')).toHaveTextContent('A timer is running on Consulting'))
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('Jane Baker started it. Stop it first.')
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(namesIn(FIRST)).toEqual(['Consulting', 'design'])
    expect(screen.getByRole('button', { name: 'More for Consulting' })).toHaveFocus()
  })

  it('ends with the invitation after the last active task', async () => {
    const { user } = await renderLists({ tasks: [CONSULTING] })
    await choose(user, 'Consulting', 'Archive')
    await agree(user, 'Archive Consulting?')
    expect(await screen.findByText('No tasks yet')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add a task' })).toHaveFocus())
  })

  it('restores without asking', async () => {
    const { user } = await renderLists()
    await user.click(screen.getByRole('button', { name: /1 archived task/ }))
    await user.click(screen.getByRole('button', { name: 'Restore Printing' }))
    expect(await screen.findByText('Printing is back.')).toBeInTheDocument()
    await waitFor(() => expect(namesIn(FIRST)).toEqual(['Consulting', 'design', 'Printing']))
    expect(screen.queryByText(/archived task/)).not.toBeInTheDocument()
  })

  it('gives the keyboard to the next archived task after a restore', async () => {
    const { user } = await renderLists({ tasks: [CONSULTING, PRINTING, { ...PRINTING, id: 36, name: 'Scanning' }] })
    await user.click(screen.getByRole('button', { name: /2 archived tasks/ }))
    await user.click(screen.getByRole('button', { name: 'Restore Printing' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'More for Scanning' })).toHaveFocus())
  })

  it('keeps the keyboard on the page when the task was archived but the reply was lost', async () => {
    const { user, server } = await renderLists({ routes: { [`POST ${at('/tasks/31/archive')}`]: LOST } })
    await choose(user, 'Consulting', 'Archive')
    server.on({ [TASKS]: json([{ ...CONSULTING, archived_at: '2027-01-01T12:00:00Z' }, DESIGN]) })
    await agree(user, 'Archive Consulting?')
    await waitFor(() => expect(screen.getByTestId('dialog-title')).toHaveTextContent('Oops!'))
    await waitFor(() => expect(namesIn(FIRST)).toEqual(['design']))
    await user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'More for design' })).toHaveFocus())
  })

  it('says so when something else goes wrong, and loads the list again', async () => {
    const { user, server } = await renderLists({ routes: { [`POST ${at('/tasks/35/restore')}`]: fail('That did not work.', 400) } })
    await user.click(screen.getByRole('button', { name: /1 archived task/ }))
    await user.click(screen.getByRole('button', { name: 'Restore Printing' }))
    expect(await screen.findByTestId('dialog-message')).toHaveTextContent('That did not work.')
    await waitFor(() => expect(server.calls(TASKS)).toHaveLength(2))
  })
})

describe('deleting', () => {
  const USED = { ...CONSULTING, time_entry_count: 42 }

  it('asks, and then the task is gone', async () => {
    const { user } = await renderLists()
    await choose(user, 'Travel', 'Delete')
    expect(await screen.findByTestId('dialog-message')).toHaveTextContent('It will be gone for good.')
    await agree(user, 'Delete Travel?')
    expect(await screen.findByText('Travel has been deleted.')).toBeInTheDocument()
    await waitFor(() => expect(namesIn(OTHER)).toEqual(['Advice']))
    await waitFor(() => expect(screen.getByTestId('task-add-other')).toHaveFocus())
  })

  it('takes the task away even when the new list does not arrive', async () => {
    const { user, server } = await renderLists()
    server.on({ [TASKS]: fail('no', 500) })
    await choose(user, 'Travel', 'Delete')
    await agree(user, 'Delete Travel?')
    await waitFor(() => expect(namesIn(OTHER)).toEqual(['Advice']))
    await waitFor(() => expect(screen.getByTestId('task-add-other')).toHaveFocus())
  })

  it('explains at once why a task with time stays, and archives it from there', async () => {
    const { user, server } = await renderLists({ tasks: [USED, DESIGN] })
    await choose(user, 'Consulting', 'Delete')
    expect(await screen.findByTestId('dialog-message')).toHaveTextContent('It has 42 time entries. You can archive it instead.')
    expect(screen.getByTestId('dialog-confirm')).toHaveTextContent('Archive')
    await agree(user, 'Consulting stays')
    expect(await screen.findByText('Consulting has been archived.')).toBeInTheDocument()
    expect(server.calls(`DELETE ${at('/tasks/31')}`)).toHaveLength(0)
    expect(server.calls(`POST ${at('/tasks/31/archive')}`)).toHaveLength(1)
  })

  it('explains it too when only the server knows of the time', async () => {
    const { user, server } = await renderLists({ routes: { [`DELETE ${at('/tasks/33')}`]: { status: 409, body: { error: 'In use.', code: 'in_use', details: { time_entries: 1 } } } } })
    await choose(user, 'Travel', 'Delete')
    await agree(user, 'Delete Travel?')
    await waitFor(() => expect(screen.getByTestId('dialog-message')).toHaveTextContent('It has 1 time entry. You can archive it instead.'))
    await agree(user, 'Travel stays')
    expect(await screen.findByText('Travel has been archived.')).toBeInTheDocument()
    expect(server.calls(`POST ${at('/tasks/33/archive')}`)).toHaveLength(1)
  })

  it('has nothing to offer for an archived task with time', async () => {
    const { user } = await renderLists({ tasks: [CONSULTING, { ...PRINTING, time_entry_count: 3 }] })
    await user.click(screen.getByRole('button', { name: /1 archived task/ }))
    await choose(user, 'Printing', 'Delete')
    expect(await screen.findByTestId('dialog-message')).toHaveTextContent('It has 3 time entries, so it can only be archived.')
    expect(screen.queryByTestId('dialog-cancel')).not.toBeInTheDocument()
  })

  it('deletes an archived task', async () => {
    const { user } = await renderLists({ tasks: [CONSULTING, PRINTING, TRAVEL] })
    await user.click(screen.getByRole('button', { name: /1 archived task/ }))
    await choose(user, 'Printing', 'Delete')
    await agree(user, 'Delete Printing?')
    await waitFor(() => expect(screen.queryByText(/archived task/)).not.toBeInTheDocument())
  })
})
