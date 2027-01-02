//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { track } from '../lib/analytics'
import { api } from '../lib/api'
import { accountKey } from './core'
import { orEmpty } from './normalize'
import { useAccountQuery, type ReadOptions } from './query'
import type { Task } from './types'

/** Which tasks of the business to list. */
export type TaskStatus = 'active' | 'archived' | 'all'

/** Everything about a task that can be saved. */
export type TaskFields = Pick<Task, 'name' | 'billable_by_default' | 'default_rate_cents' | 'is_default'>

/** How many projects a task was put on. */
export interface AddedToProjects {
  /** Projects that never had it. They start with the task's own settings. */
  added: number
  /** Projects that had it before. They have their old settings back. */
  restored: number
  unchanged: number
}

/**
 * Returns the name as the server stores it: without spaces at its ends and without double ones.
 */
export function cleanTaskName(name: string): string {
  return name.trim().replace(/\s+/g, ' ')
}

/**
 * Builds the body the server takes for a task. All of it is always sent, because the server replaces the whole task.
 */
function taskBody({ name, billable_by_default, default_rate_cents, is_default }: TaskFields): TaskFields {
  return { name: cleanTaskName(name), billable_by_default, default_rate_cents, is_default }
}

/**
 * Gets the tasks of the business, by name. It asks for as many as a business can have, so none is left out.
 */
export async function listTasks(status: TaskStatus = 'active'): Promise<Task[]> {
  return orEmpty(await api.get<Task[] | null>('/tasks', { query: { status, limit: 500 } }))
}

/**
 * Adds a task to the list of the business. It is on no project yet. The same `clientUuid` again returns the task that
 * was made the first time, as it is now, so a try after a lost reply makes no second one.
 */
export async function createTask(task: TaskFields, clientUuid: string): Promise<Task> {
  const saved = await api.post<Task>('/tasks', { ...taskBody(task), client_uuid: clientUuid })
  track('task-create')
  return saved
}

/**
 * Saves a task. The whole task has to be passed, not only what changed.
 */
export async function updateTask(id: number, task: TaskFields): Promise<Task> {
  const saved = await api.put<Task>(`/tasks/${id}`, taskBody(task))
  track('task-update')
  return saved
}

/**
 * Takes a task out of every picker. Its time and its place on projects stay.
 */
export async function archiveTask(id: number): Promise<Task> {
  const saved = await api.post<Task>(`/tasks/${id}/archive`)
  track('task-archive')
  return saved
}

/**
 * Brings a task back to the list and to every project that had it.
 */
export async function restoreTask(id: number): Promise<Task> {
  const saved = await api.post<Task>(`/tasks/${id}/restore`)
  track('task-restore')
  return saved
}

/**
 * Deletes a task for good. The server refuses it with the code `in_use` when the task has time.
 */
export async function deleteTask(id: number): Promise<void> {
  await api.delete(`/tasks/${id}`)
  track('task-delete')
}

/**
 * Puts a task on every active project that does not have it.
 */
export async function addTaskToProjects(id: number): Promise<AddedToProjects> {
  const result = await api.post<AddedToProjects>(`/tasks/${id}/add-to-projects`)
  track('task-add-to-projects')
  return result
}

/**
 * The tasks of the business. `refresh('tasks')` loads them again.
 */
export function useTasks(status: TaskStatus = 'active', options?: ReadOptions) {
  return useAccountQuery(['tasks', 'list', status], () => listTasks(status), options)
}

/**
 * Returns a function that waits for a change, makes it in the list of all tasks at once, and marks every list of tasks
 * as old. What is on screen is then right even when the new list does not arrive.
 */
function useTaskChange() {
  const client = useQueryClient()
  return useCallback(
    async <Result>(change: Promise<Result>, apply: (list: Task[], result: Result) => Task[]): Promise<Result> => {
      // Another business can be open by the time the reply is in, so the lists to change are settled now.
      const tasks = accountKey('tasks')
      const result = await change
      // A load that began before the change would bring the old list back.
      await client.cancelQueries({ queryKey: tasks })
      client.setQueryData<Task[]>([...tasks, 'list', 'all'], (list) => list && apply(list, result))
      void client.invalidateQueries({ queryKey: tasks })
      return result
    },
    [client],
  )
}

/**
 * Returns a function that waits for a new or changed task and shows it in the list of all tasks at once. Nobody then
 * waits for a whole list before the next task can be typed.
 */
export function useKeepTask(): (change: Promise<Task>) => Promise<Task> {
  const change = useTaskChange()
  return useCallback((saving) => change(saving, (list, saved) => (list.some((task) => task.id === saved.id) ? list.map((task) => (task.id === saved.id ? saved : task)) : [...list, saved])), [change])
}

/**
 * Returns a function that waits until a task is deleted and takes it out of the list of all tasks at once.
 */
export function useDropTask(): (id: number, deletion: Promise<void>) => Promise<void> {
  const change = useTaskChange()
  return useCallback((id, deletion) => change(deletion, (list) => list.filter((task) => task.id !== id)), [change])
}
