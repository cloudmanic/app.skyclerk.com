//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderApiHook, taskFixture } from '../../api/testing'
import type { Task } from '../../api/types'
import { ApiError } from '../../lib/api'
import { addQuestion, draftOf, fieldsOf, groupOf, groupTasks, isSameTask, missingLine, nameProblem, namesake, newDraft, projectCount, timeEntriesOf, timerMessage, useTaskForm } from './tasks'
import { ADVICE, ALL_TASKS, CONSULTING, DESIGN, PRINTING, TRAVEL } from './testData'

/** Returns the names of tasks. */
const names = (tasks: Task[]) => tasks.map((task) => task.name)

/** Builds a refusal with a code, as the server sends one. */
const refusal = (code: string, details: Record<string, unknown> = {}) => new ApiError(409, 'No.', {}, { code, details })

describe('groupTasks', () => {
  it('puts every task in one list, by name whatever its capitals', () => {
    const groups = groupTasks(ALL_TASKS)
    expect(names(groups.default)).toEqual(['Consulting', 'design'])
    expect(names(groups.other)).toEqual(['Advice', 'Travel'])
    expect(names(groups.archived)).toEqual(['Printing'])
  })

  it('leaves the list it was given as it is', () => {
    const tasks = [TRAVEL, ADVICE]
    groupTasks(tasks)
    expect(names(tasks)).toEqual(['Travel', 'Advice'])
  })

  it('counts an archived task as archived, whatever list it was in', () => {
    expect(groupOf({ is_default: true, archived_at: '2026-12-02T12:00:00Z' })).toBe('archived')
    expect(groupOf(CONSULTING)).toBe('default')
    expect(groupOf(TRAVEL)).toBe('other')
  })
})

describe('the form of a task', () => {
  it('shows no rate as blank, and saves blank as no rate', () => {
    expect(draftOf(DESIGN)).toEqual({ name: 'design', billable: true, rateCents: null, isDefault: true })
    expect(fieldsOf(draftOf(DESIGN)).default_rate_cents).toBe(0)
    expect(fieldsOf(draftOf(CONSULTING))).toEqual({ name: 'Consulting', billable_by_default: true, default_rate_cents: 12000, is_default: true })
  })

  it('saves no rate for work that is not billable, and a clean name', () => {
    expect(fieldsOf({ name: '  Site   visits ', billable: false, rateCents: 9000, isDefault: false })).toEqual({ name: 'Site visits', billable_by_default: false, default_rate_cents: 0, is_default: false })
  })

  it('starts a new task as billable', () => {
    expect(newDraft(false)).toEqual({ name: '', billable: true, rateCents: null, isDefault: false })
  })

  it('compares what would be saved', () => {
    const fields = fieldsOf(draftOf(CONSULTING))
    expect(isSameTask(fields, { ...fields })).toBe(true)
    for (const other of [{ name: 'Advice' }, { billable_by_default: false }, { default_rate_cents: 1 }, { is_default: false }]) expect(isSameTask(fields, { ...fields, ...other })).toBe(false)
  })
})

describe('nameProblem', () => {
  it.each([
    ['', 'Give the task a name.'],
    ['   ', 'Give the task a name.'],
    ['CONSULTING', 'You already have a task with this name.'],
    ['a'.repeat(256), 'This name is too long.'],
    ['a'.repeat(255), null],
    // Each of these is one character that `length` counts as two.
    ['\u{1F4D0}'.repeat(255), null],
    ['Copywriting', null],
  ])('looks at %j', (name, problem) => {
    expect(nameProblem(name, ALL_TASKS)).toBe(problem)
  })

  it('finds the archived task that has the name', () => {
    expect(namesake(' printing ', ALL_TASKS)).toBe(PRINTING)
    expect(namesake('Copywriting', ALL_TASKS)).toBeUndefined()
  })
})

describe('the words about projects', () => {
  it.each([
    [0, 'On no projects'],
    [1, 'On 1 project'],
    [5, 'On 5 projects'],
  ])('says for %i that it is "%s"', (count, words) => {
    expect(projectCount(taskFixture({ active_project_count: count }))).toBe(words)
  })

  it.each([
    [5, 3, '3 of your 8 projects do not have it yet'],
    [7, 1, '1 of your 8 projects does not have it yet'],
    [0, 1, 'Your only project does not have it yet'],
    [8, 0, 'All your projects have it'],
  ])('with %i projects that have it and %i that do not', (active, missing, words) => {
    expect(missingLine(taskFixture({ active_project_count: active, missing_project_count: missing }))).toBe(words)
  })

  it('asks about one project and about several', () => {
    expect(addQuestion('Consulting', 3)).toEqual({
      title: 'Add Consulting to 3 projects?',
      message: 'They get it with the billable setting and rate you see here. A project that had it before gets its old settings back.',
    })
    expect(addQuestion('Consulting', 1).title).toBe('Add Consulting to 1 project?')
    expect(addQuestion('Consulting', 1).message).not.toContain('They')
  })
})

describe('timeEntriesOf', () => {
  it('reads how much time is in the way, and only from that refusal', () => {
    expect(timeEntriesOf(refusal('in_use', { time_entries: 42 }))).toBe(42)
    expect(timeEntriesOf(refusal('in_use'))).toBe(0)
    expect(timeEntriesOf(refusal('timer_running'))).toBeNull()
    expect(timeEntriesOf(new Error('gone'))).toBeNull()
  })
})

describe('timerMessage', () => {
  /** Returns what is said about the timers of these people. */
  const say = (...people: string[]) => timerMessage(refusal('timer_running', { timers: people.map((name, id) => ({ time_entry_id: id, user: { id, name }, date: '2027-01-01' })) }), 'Consulting')?.message

  it('names whose timer runs', () => {
    expect(timerMessage(refusal('timer_running', { timers: [{ user: { name: 'Jane Baker' } }] }), 'Consulting')).toEqual({ title: 'A timer is running on Consulting', message: 'Jane Baker started it. Stop it first.' })
    expect(say('Jane Baker', 'Jane Baker')).toBe('Jane Baker started it. Stop it first.')
    expect(say('Jane Baker', 'Sam Ortiz')).toBe('Jane Baker and Sam Ortiz each started one. Stop them first.')
  })

  it('says what the server said when it names nobody, and nothing about another error', () => {
    expect(timerMessage(refusal('timer_running'), 'Consulting')?.message).toBe('No.')
    expect(timerMessage(refusal('in_use'), 'Consulting')).toBeNull()
    expect(timerMessage(new Error('gone'), 'Consulting')).toBeNull()
  })
})

describe('useTaskForm', () => {
  /** Runs the form of a new task among the tasks of the test business. */
  function renderForm(start = newDraft(true, 'Copywriting')) {
    const onArchivedName = vi.fn(async () => {})
    return { onArchivedName, ...renderApiHook(() => useTaskForm({ start, others: ALL_TASKS, onArchivedName })) }
  }

  it('returns what to save when all is well', async () => {
    const { result } = renderForm()
    await act(async () => expect(await result.current.check()).toEqual({ name: 'Copywriting', billable_by_default: true, default_rate_cents: 0, is_default: true }))
    expect(result.current.problems).toEqual({})
  })

  it('says what is wrong with both fields, and takes back only what was about the changed one', async () => {
    const { result } = renderForm({ name: 'Advice', billable: true, rateCents: 100_000_001, isDefault: true })
    await act(async () => expect(await result.current.check()).toBeNull())
    expect(result.current.problems).toEqual({ name: 'You already have a task with this name.', rate: 'The rate must be between 0 and 1,000,000.00.' })
    act(() => result.current.change({ rateCents: 100_000_000 }))
    expect(result.current.problems).toEqual({ name: 'You already have a task with this name.', rate: null })
  })

  it('hands over an archived task that has the name', async () => {
    const { result, onArchivedName } = renderForm(newDraft(true, 'printing'))
    await act(async () => expect(await result.current.check()).toBeNull())
    expect(onArchivedName).toHaveBeenCalledExactlyOnceWith(PRINTING)
    expect(result.current.problems).toEqual({})
  })

  it('does not save over an amount it cannot read, unless the rate does not count', async () => {
    const { result } = renderForm()
    act(() => result.current.setUnreadable('This is not an amount.'))
    await act(async () => expect(await result.current.check()).toBeNull())
    expect(result.current.isUnreadable).toBe(true)
    act(() => result.current.change({ billable: false }))
    expect(result.current.isUnreadable).toBe(false)
    await act(async () => expect(await result.current.check()).not.toBeNull())
  })

  it('puts a refusal under its field, or under the form', async () => {
    const { result } = renderForm()
    await act(async () => expect(await result.current.send(() => Promise.reject(new ApiError(400, 'x', { name: 'This name is too long.' })))).toBeNull())
    expect(result.current.problems).toEqual({ name: 'This name is too long.', rate: null })
    await act(async () => expect(await result.current.send(() => Promise.reject(new ApiError(422, 'You have too many tasks.')))).toBeNull())
    expect(result.current.problems).toEqual({ form: 'You have too many tasks.' })
    await act(async () => expect(await result.current.send(() => Promise.resolve(5))).toBe(5))
    expect(result.current.problems).toEqual({})
    expect(result.current.busy).toBe(false)
  })
})
