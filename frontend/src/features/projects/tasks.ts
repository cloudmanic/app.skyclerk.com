//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useEffect, useRef, useState, type RefObject } from 'react'
import { cleanTaskName, type TaskFields } from '../../api/tasks'
import type { Task } from '../../api/types'
import { ApiError, errorMessage, fieldError } from '../../lib/api'
import { joinWords, plural } from '../../lib/text'

/** The lists a task can be in. Every task is in exactly one. */
export type TaskGroup = 'default' | 'other' | 'archived'

/** The lists a task can be added to. The list decides if new projects start with it. */
export type OpenGroup = Exclude<TaskGroup, 'archived'>

const MAX_NAME = 255

/** The highest rate for an hour: 1,000,000.00. */
const MAX_RATE_CENTS = 100_000_000

// These are the server's own sentences, so that a form reads the same whoever finds the mistake.
const NO_NAME = 'Give the task a name.'
export const NAME_TAKEN = 'You already have a task with this name.'
const NAME_TOO_LONG = 'This name is too long.'
const RATE_LIMIT = 'The rate must be between 0 and 1,000,000.00.'

/**
 * Says which list a task is in.
 */
export function groupOf(task: Pick<Task, 'is_default' | 'archived_at'>): TaskGroup {
  if (task.archived_at) return 'archived'
  return task.is_default ? 'default' : 'other'
}

/**
 * Splits the tasks into their lists, each in alphabetical order. Capitals do not count.
 */
export function groupTasks(tasks: Task[]): Record<TaskGroup, Task[]> {
  const groups: Record<TaskGroup, Task[]> = { default: [], other: [], archived: [] }
  for (const task of [...tasks].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id - b.id)) groups[groupOf(task)].push(task)
  return groups
}

/** A task while it is typed. */
export interface TaskDraft {
  name: string
  billable: boolean
  /** Kept while the task is not billable, so that it is back when the switch is. Null is blank. */
  rateCents: number | null
  isDefault: boolean
}

/**
 * A task that is not typed in yet. Most work is billable.
 */
export function newDraft(isDefault: boolean, name: string = ''): TaskDraft {
  return { name, billable: true, rateCents: null, isDefault }
}

/**
 * The form of a stored task. No rate is stored as 0, and the field shows it empty.
 */
export function draftOf(task: Task): TaskDraft {
  return { name: task.name, billable: task.billable_by_default, rateCents: task.default_rate_cents || null, isDefault: task.is_default }
}

/**
 * What is saved of a form. A task that is not billable has no rate.
 */
export function fieldsOf(draft: TaskDraft): TaskFields {
  return { name: cleanTaskName(draft.name), billable_by_default: draft.billable, default_rate_cents: draft.billable ? (draft.rateCents ?? 0) : 0, is_default: draft.isDefault }
}

/**
 * Says whether two versions of a task would be saved the same.
 */
export function isSameTask(one: TaskFields, other: TaskFields): boolean {
  return one.name === other.name && one.billable_by_default === other.billable_by_default && one.default_rate_cents === other.default_rate_cents && one.is_default === other.is_default
}

/**
 * Finds the task that has a name already. Capitals and extra spaces do not count.
 */
export function namesake(name: string, tasks: Task[]): Task | undefined {
  const wanted = cleanTaskName(name).toLowerCase()
  return tasks.find((task) => task.name.toLowerCase() === wanted)
}

/**
 * Says what is wrong with a name, or returns null. `others` are all tasks but the one that gets the name.
 */
export function nameProblem(name: string, others: Task[]): string | null {
  const clean = cleanTaskName(name)
  if (!clean) return NO_NAME
  // The server counts characters, and `length` would count some of them twice.
  if ([...clean].length > MAX_NAME) return NAME_TOO_LONG
  return namesake(clean, others) ? NAME_TAKEN : null
}

/** What is wrong with a form: under a field, or about the whole. */
export interface TaskProblems {
  name?: string | null
  rate?: string | null
  form?: string
}

interface TaskFormOptions {
  start: TaskDraft
  /** Every task but the one in the form, archived ones too. */
  others: Task[]
  /** Runs when an archived task has the name. Nothing is sent then. */
  onArchivedName: (task: Task) => Promise<void>
}

/** A form for a task, as the new row and the sheet both use it. */
export interface TaskForm {
  /** Put it on the `<form>`. After a refusal the cursor goes to the field that is wrong. */
  ref: RefObject<HTMLFormElement | null>
  draft: TaskDraft
  change: (part: Partial<TaskDraft>) => void
  problems: TaskProblems
  /** Shows something that the form could not know by itself. */
  refuse: (problems: TaskProblems) => void
  /** Hears from the rate field that its text is no amount. */
  setUnreadable: (problem: string | null) => void
  /** True for text in the rate field that is no amount, while the rate counts. */
  isUnreadable: boolean
  busy: boolean
  /** Returns what to save, or null when something is wrong. That is on screen then. */
  check: () => Promise<TaskFields | null>
  /** Runs a save and returns its result, or null after a refusal. That is on screen then. */
  send: <Result>(save: () => Promise<Result>) => Promise<Result | null>
}

/**
 * Keeps what is typed about a task, with what is wrong with it. Nothing that was typed is lost after a refusal.
 */
export function useTaskForm({ start, others, onArchivedName }: TaskFormOptions): TaskForm {
  const ref = useRef<HTMLFormElement>(null)
  const [draft, setDraft] = useState(start)
  const [problems, setProblems] = useState<TaskProblems>({})
  const [unreadable, setUnreadable] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [refusals, setRefusals] = useState(0)
  // The rate field keeps its text while it is hidden, but what is wrong with it must not stop a save then.
  const isUnreadable = draft.billable && unreadable !== null

  useEffect(() => {
    if (refusals === 0) return
    const wrong = ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
    // A button that is switched off while a save runs loses the keyboard, and nothing gives it back.
    const isLost = document.activeElement === document.body
    ;(wrong ?? (isLost ? ref.current?.querySelector('input') : null))?.focus()
    // What is wrong stands under the field, and a field at the foot of the window comes into view without it.
    ref.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: 'nearest' })
  }, [refusals])

  /** Shows what is wrong, in place of what was wrong before. */
  function refuse(next: TaskProblems) {
    setProblems(next)
    setRefusals((count) => count + 1)
  }

  /** Changes the form. What was said about a field was about what was in it before. */
  function change(part: Partial<TaskDraft>) {
    setDraft((now) => ({ ...now, ...part }))
    setProblems(({ name, rate }) => ({ name: 'name' in part ? null : name, rate: 'rateCents' in part ? null : rate }))
  }

  /** Checks the form with the list on screen, before the server is asked. */
  async function check(): Promise<TaskFields | null> {
    const fields = fieldsOf(draft)
    const taken = namesake(fields.name, others)
    if (taken?.archived_at) {
      await onArchivedName(taken)
      return null
    }
    const name = nameProblem(fields.name, others)
    const rate = fields.default_rate_cents > MAX_RATE_CENTS ? RATE_LIMIT : null
    if (!name && !rate && !isUnreadable) return fields
    refuse({ name, rate })
    return null
  }

  /** Runs a save, and puts a refusal where it belongs. */
  async function send<Result>(save: () => Promise<Result>): Promise<Result | null> {
    setBusy(true)
    setProblems({})
    try {
      return await save()
    } catch (error) {
      const wrong = { name: fieldError(error, 'name'), rate: fieldError(error, 'default_rate_cents') }
      refuse(wrong.name || wrong.rate ? wrong : { form: errorMessage(error) })
      return null
    } finally {
      setBusy(false)
    }
  }

  return { ref, draft, change, problems, refuse, setUnreadable, isUnreadable, busy, check, send }
}

/**
 * Says how many projects have a task, for the top of its sheet.
 */
export function projectCount(task: Task): string {
  return task.active_project_count === 0 ? 'On no projects' : `On ${plural(task.active_project_count, 'project')}`
}

/**
 * Says how many projects do not have a task yet.
 */
export function missingLine(task: Task): string {
  const missing = task.missing_project_count
  const all = missing + task.active_project_count
  if (missing === 0) return 'All your projects have it'
  if (all === 1) return 'Your only project does not have it yet'
  return `${missing.toLocaleString('en-US')} of your ${all.toLocaleString('en-US')} projects ${missing === 1 ? 'does' : 'do'} not have it yet`
}

/**
 * What to ask before a task goes on the projects that do not have it.
 */
export function addQuestion(name: string, missing: number): { title: string; message: string } {
  return {
    title: `Add ${name} to ${plural(missing, 'project')}?`,
    message:
      missing === 1
        ? 'It gets the task with the billable setting and rate you see here. If it had the task before, it gets its old settings back.'
        : 'They get it with the billable setting and rate you see here. A project that had it before gets its old settings back.',
  }
}

/**
 * Says what keeps a task from being deleted, or returns null when the error is about something else.
 */
export function timeEntriesOf(error: unknown): number | null {
  if (!(error instanceof ApiError) || error.code !== 'in_use') return null
  return typeof error.details.time_entries === 'number' ? error.details.time_entries : 0
}

/**
 * What to say when a task cannot be archived because of a timer: whose it is. Returns null when the error is about
 * something else.
 */
export function timerMessage(error: unknown, name: string): { title: string; message: string } | null {
  if (!(error instanceof ApiError) || error.code !== 'timer_running') return null
  const title = `A timer is running on ${name}`
  const timers = Array.isArray(error.details.timers) ? (error.details.timers as Array<{ user?: { name?: string } }>) : []
  const people = [...new Set(timers.map((timer) => timer.user?.name ?? '').filter(Boolean))]
  if (people.length === 0) return { title, message: error.message }
  if (people.length === 1) return { title, message: `${people[0]} started it. Stop it first.` }
  return { title, message: `${joinWords(people)} each started one. Stop them first.` }
}
