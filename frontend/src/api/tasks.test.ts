//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { track } from '../lib/analytics'
import { signInForTest } from '../test/render'
import { fail, failFields, json, mockServer, NO_CONTENT } from '../test/server'
import { addTaskToProjects, archiveTask, cleanTaskName, createTask, deleteTask, listTasks, restoreTask, updateTask, useDropTask, useKeepTask, useTasks, type TaskFields } from './tasks'
import { renderApiHook, taskFixture } from './testing'
import type { Task } from './types'

vi.mock('../lib/analytics', () => ({ identify: vi.fn(), resetAnalytics: vi.fn(), track: vi.fn() }))

const TASKS = 'GET /api/v3/1/tasks'
const CONSULTING = taskFixture()
const DESIGN = taskFixture({ id: 32, name: 'Design' })
const FIELDS: TaskFields = { name: 'Consulting', billable_by_default: true, default_rate_cents: 12000, is_default: true }

beforeEach(() => {
  vi.mocked(track).mockClear()
  signInForTest()
})

describe('cleanTaskName', () => {
  it('takes away the spaces at the ends and the double ones', () => {
    expect(cleanTaskName('  Site \t visits ')).toBe('Site visits')
    expect(cleanTaskName('   ')).toBe('')
  })
})

describe('listTasks', () => {
  it('asks for the active tasks, and for as many as a business can have', async () => {
    const server = mockServer({ [TASKS]: json([CONSULTING]) })
    expect(await listTasks()).toEqual([CONSULTING])
    expect(server.requests[0].query).toEqual({ status: 'active', limit: '500' })
  })

  it('can ask for all of them, and reads nothing as no tasks', async () => {
    const server = mockServer({ [TASKS]: json(null) })
    expect(await listTasks('all')).toEqual([])
    expect(server.requests[0].query.status).toBe('all')
  })
})

describe('createTask', () => {
  it('sends the whole task with a clean name and the id that keeps a second try from making two', async () => {
    const server = mockServer({ 'POST /api/v3/1/tasks': { status: 201, body: CONSULTING } })
    expect(await createTask({ ...CONSULTING, name: ' Consulting ' }, 'abc-1')).toEqual(CONSULTING)
    expect(server.requests[0].body).toEqual({ ...FIELDS, client_uuid: 'abc-1' })
    expect(track).toHaveBeenCalledExactlyOnceWith('task-create')
  })

  it('throws what the server said and records nothing', async () => {
    mockServer({ 'POST /api/v3/1/tasks': failFields({ name: 'You already have a task with this name.' }) })
    await expect(createTask(FIELDS, 'abc-1')).rejects.toMatchObject({ fields: { name: 'You already have a task with this name.' } })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('updateTask', () => {
  it('sends the four fields and nothing else of the task', async () => {
    const server = mockServer({ 'PUT /api/v3/1/tasks/31': json({ ...CONSULTING, name: 'Advice' }) })
    expect((await updateTask(31, { ...CONSULTING, name: 'Advice' })).name).toBe('Advice')
    expect(server.requests[0].body).toEqual({ ...FIELDS, name: 'Advice' })
    expect(track).toHaveBeenCalledExactlyOnceWith('task-update')
  })
})

describe('the other changes to a task', () => {
  it('archives and restores, and gives the task back', async () => {
    const archived = { ...CONSULTING, archived_at: '2027-01-01T12:00:00Z' }
    mockServer({ 'POST /api/v3/1/tasks/31/archive': json(archived), 'POST /api/v3/1/tasks/31/restore': json(CONSULTING) })
    expect(await archiveTask(31)).toEqual(archived)
    expect(await restoreTask(31)).toEqual(CONSULTING)
    expect(vi.mocked(track).mock.calls).toEqual([['task-archive'], ['task-restore']])
  })

  it('deletes', async () => {
    const server = mockServer({ 'DELETE /api/v3/1/tasks/31': NO_CONTENT })
    await expect(deleteTask(31)).resolves.toBeUndefined()
    expect(server.requests).toHaveLength(1)
    expect(track).toHaveBeenCalledExactlyOnceWith('task-delete')
  })

  it('puts the task on every project and says on how many', async () => {
    mockServer({ 'POST /api/v3/1/tasks/31/add-to-projects': json({ added: 2, restored: 1, unchanged: 5 }) })
    expect(await addTaskToProjects(31)).toEqual({ added: 2, restored: 1, unchanged: 5 })
    expect(track).toHaveBeenCalledExactlyOnceWith('task-add-to-projects')
  })
})

describe('useTasks', () => {
  it('keeps each list under a "tasks" key', async () => {
    mockServer({ [TASKS]: json([CONSULTING]) })
    const { result, client } = renderApiHook(() => useTasks('all'))
    await waitFor(() => expect(result.current.data).toEqual([CONSULTING]))
    expect(client.getQueryData(['account', 1, 'tasks', 'list', 'all'])).toEqual([CONSULTING])
  })

  it('can be told to wait', async () => {
    const server = mockServer({ [TASKS]: json([]) })
    renderApiHook(() => useTasks('active', { enabled: false }))
    await Promise.resolve()
    expect(server.requests).toHaveLength(0)
  })
})

describe('useKeepTask', () => {
  it('shows a changed and a new task at once, then loads the tasks again', async () => {
    const server = mockServer({ [TASKS]: json([CONSULTING]) })
    const { result, client } = renderApiHook(() => ({ keep: useKeepTask(), all: useTasks('all') }))
    await waitFor(() => expect(result.current.all.data).toHaveLength(1))
    client.setQueryData(['account', 1, 'tasks', 'list', 'active'], [])

    // The list does not answer yet, so what is shown can only come from the replies.
    server.on({ [TASKS]: () => new Promise(() => {}) })
    await result.current.keep(Promise.resolve({ ...CONSULTING, name: 'Advice' }))
    await result.current.keep(Promise.resolve(DESIGN))
    await waitFor(() => expect(result.current.all.data?.map((task) => task.name)).toEqual(['Advice', 'Design']))
    expect(client.getQueryState(['account', 1, 'tasks', 'list', 'active'])?.isInvalidated).toBe(true)
    expect(server.calls(TASKS).length).toBeGreaterThan(1)
  })

  it('is not undone by a list that was on its way before the change', async () => {
    mockServer()
    const { result, client } = renderApiHook(() => useKeepTask())
    const key = ['account', 1, 'tasks', 'list', 'all']
    client.setQueryData(key, [CONSULTING])
    let answer: (list: Task[]) => void = () => {}
    const old = client.fetchQuery({ queryKey: key, queryFn: () => new Promise<Task[]>((resolve) => (answer = resolve)) }).catch(() => {})
    await result.current(Promise.resolve({ ...CONSULTING, name: 'Advice' }))
    answer([CONSULTING])
    await old
    expect(client.getQueryData<Task[]>(key)?.[0].name).toBe('Advice')
  })

  it('leaves the list alone when the change fails', async () => {
    const server = mockServer({ [TASKS]: json([CONSULTING]) })
    const { result } = renderApiHook(() => ({ keep: useKeepTask(), all: useTasks('all') }))
    await waitFor(() => expect(result.current.all.data).toHaveLength(1))
    await expect(result.current.keep(Promise.reject(new Error('no')))).rejects.toThrow('no')
    expect(result.current.all.data).toEqual([CONSULTING])
    expect(server.calls(TASKS)).toHaveLength(1)
  })
})

describe('useDropTask', () => {
  it('takes the task away at once, and asks for the list again', async () => {
    const server = mockServer({ [TASKS]: json([CONSULTING, DESIGN]) })
    const { result } = renderApiHook(() => ({ drop: useDropTask(), all: useTasks('all') }))
    await waitFor(() => expect(result.current.all.data).toHaveLength(2))
    server.on({ [TASKS]: fail('no', 500) })
    await result.current.drop(31, Promise.resolve())
    await waitFor(() => expect(result.current.all.data).toEqual([DESIGN]))
    await waitFor(() => expect(server.calls(TASKS)).toHaveLength(2))
    expect(result.current.all.data).toEqual([DESIGN])
  })

  it('leaves the task when it could not be deleted', async () => {
    mockServer({ [TASKS]: json([CONSULTING]) })
    const { result } = renderApiHook(() => ({ drop: useDropTask(), all: useTasks('all') }))
    await waitFor(() => expect(result.current.all.data).toHaveLength(1))
    await expect(result.current.drop(31, Promise.reject(new Error('no')))).rejects.toThrow('no')
    expect(result.current.all.data).toEqual([CONSULTING])
  })
})
