//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import type { Member } from '../../api/members'
import type { ProjectInput, UnsavedRates } from '../../api/projects'
import type { BillBy, BudgetBy, Project, ProjectType, Task } from '../../api/types'
import { ApiError, errorMessage } from '../../lib/api'
import { decodeEntities, joinWords } from '../../lib/text'

/** What a budget is counted in. */
export type BudgetKind = 'none' | 'hours' | 'money'

/** What gets a number of its own in a budget. */
export type Covers = 'project' | 'task' | 'person'

/** Who the project is for. */
export interface ClientChoice {
  id: number
  name: string
}

/** A task in the list of the form. Only the ticked ones are on the project. */
export interface TaskRow {
  id: number
  name: string
  isOn: boolean
  /** The business does not use the task any more. */
  isArchived: boolean
  /** An archived task can stay on a project, but the server takes none that is not there. */
  canBeOn: boolean
  billable: boolean
  /** Null is blank, which is no rate. */
  rateCents: number | null
  /** True while the task of a new project has no rate of its own. It then shows the rate of the whole project. */
  followsRate: boolean
  /** Null is not counted, and 0 is a budget of nothing. */
  seconds: number | null
  cents: number | null
}

/** A person in the list of the form. */
export interface PersonRow {
  userId: number
  name: string
  /** True for the signed-in person. */
  isMe: boolean
  isArchived: boolean
  /** The person's rate in the business. Null is not known, as for somebody who left. */
  ownRateCents: number | null
  /** The rate for this project. Null is the own rate, and 0 is free. */
  rateCents: number | null
  /** Null is not counted, and 0 is a budget of nothing. */
  seconds: number | null
}

/** A project while it is typed. An amount stays here while the form does not show it, so that it is never lost. */
export interface ProjectDraft {
  isNew: boolean
  client: ClientChoice | null
  name: string
  code: string
  notes: string
  startsOn: string
  endsOn: string
  type: ProjectType
  /** Where the rate comes from, for each type, so that a type that is chosen again is as it was. */
  billBys: Record<ProjectType, BillBy>
  /** Null is blank, which is sent as 0. */
  rateCents: number | null
  feeCents: number | null
  feeSchedule: string
  budgetKind: BudgetKind
  covers: Covers
  seconds: number | null
  cents: number | null
  isMonthly: boolean
  countsNonBillable: boolean
  countsExpenses: boolean
  isAlertOn: boolean
  alertPercent: number | null
  /** True once the project has or had a budget. Until then the first one that is chosen turns the email on. */
  hadBudget: boolean
  /** True after a change of type took a budget in money away. It is back when the type is. */
  hasDroppedBudget: boolean
  /** False for somebody who works alone, who sees nothing about people. */
  hasPeople: boolean
  tasks: TaskRow[]
  people: PersonRow[]
}

/** A field of the form that holds a number. A task and a person are named by their id. */
export type NumberKey = 'rate' | 'fee' | 'hours' | 'amount' | 'percent' | `task.${number}.${'rate' | 'seconds' | 'cents'}` | `person.${number}.${'rate' | 'seconds'}`

/** A place of the form that can say what is wrong. */
export type FieldKey = NumberKey | 'client' | 'name' | 'code' | 'notes' | 'starts' | 'ends' | 'type' | 'billBy' | 'budget' | 'covers' | 'tasks'

/** What is wrong, by field. */
export type Problems = Partial<Record<FieldKey, string>>

/** Everything that changes while somebody types. */
export interface FormState {
  draft: ProjectDraft
  /** What the fields say about text that is no number. Their value is blank then. */
  unreadable: Problems
  /** What the last try to save found wrong. */
  problems: Problems
}

/** The most hours a budget can have: 100,000. */
export const MAX_BUDGET_SECONDS = 360_000_000

const MAX_RATE_CENTS = 100_000_000
const MAX_CENTS = 1_000_000_000_000
const MAX_NAME = 100
const MAX_CODE = 20
const MAX_NOTES = 5000

/** How much of a budget is used when the email goes out, until somebody says otherwise. */
const USUAL_PERCENT = 80

// These are the server's own sentences, so that the form reads the same whoever finds the mistake.
const RATE_LIMIT = 'The rate must be between 0 and 1,000,000.00.'
const BAD_FEE = 'The fee is not a valid amount.'
const BAD_PERCENT = 'Use a percentage from 1 to 100.'
export const BUDGET_TOO_LARGE = 'This budget is too large.'
export const UNREADABLE_HOURS = 'Type a time such as 30, 1:30 or 90m.'

/** The fields of a project as the server calls them, and where the form shows them. */
const SERVER_FIELDS: Record<string, FieldKey> = {
  client_id: 'client',
  name: 'name',
  code: 'code',
  notes: 'notes',
  starts_on: 'starts',
  ends_on: 'ends',
  type: 'type',
  bill_by: 'billBy',
  rate_cents: 'rate',
  fee_cents: 'fee',
  budget_by: 'budget',
  budget_seconds: 'hours',
  budget_cents: 'amount',
  budget_alert_percent: 'percent',
  tasks: 'tasks',
}

/**
 * Puts rows in alphabetical order. Capitals do not count.
 */
function byName(one: TaskRow, other: TaskRow): number {
  return one.name.localeCompare(other.name, undefined, { sensitivity: 'base' }) || one.id - other.id
}

/**
 * The row of a task of the business, with the settings it has there.
 */
function rowOf(task: Task, isNew: boolean): TaskRow {
  return {
    id: task.id,
    name: task.name,
    isOn: true,
    isArchived: false,
    canBeOn: true,
    billable: task.billable_by_default,
    rateCents: task.default_rate_cents || null,
    followsRate: isNew && !task.default_rate_cents,
    seconds: null,
    cents: null,
  }
}

/**
 * The row of somebody who is in the business, without anything of their own on the project.
 */
function personOf(member: Member): PersonRow {
  return { userId: member.user_id, name: member.name, isMe: member.is_me, isArchived: false, ownRateCents: member.default_rate_cents, rateCents: null, seconds: null }
}

/**
 * Starts a new project: by the hour at the owner's rate, without a budget, and with the tasks that every new project
 * gets. `members` and `tasks` are the active ones of the business.
 */
export function newProject(members: Member[], tasks: Task[], client: ClientChoice | null = null): ProjectDraft {
  return {
    isNew: true,
    client,
    name: '',
    code: '',
    notes: '',
    startsOn: '',
    endsOn: '',
    type: 'time_materials',
    billBys: { time_materials: 'project', fixed_fee: 'none', non_billable: 'none' },
    rateCents: members.find((member) => member.role === 'owner')?.default_rate_cents || null,
    feeCents: null,
    feeSchedule: 'single',
    budgetKind: 'none',
    covers: 'project',
    seconds: null,
    cents: null,
    isMonthly: false,
    countsNonBillable: true,
    countsExpenses: false,
    isAlertOn: false,
    alertPercent: USUAL_PERCENT,
    hadBudget: false,
    hasDroppedBudget: false,
    hasPeople: members.length > 1,
    tasks: tasks
      .filter((task) => task.is_default)
      .map((task) => rowOf(task, true))
      .sort(byName),
    people: members.map(personOf),
  }
}

/** What each way to count a budget is made of. */
const BUDGETS: Record<BudgetBy, [BudgetKind, Covers]> = {
  none: ['none', 'project'],
  project_hours: ['hours', 'project'],
  task_hours: ['hours', 'task'],
  person_hours: ['hours', 'person'],
  project_fees: ['money', 'project'],
  task_fees: ['money', 'task'],
}

/**
 * Reads a saved project into the form. `members` and `tasks` are the active ones of the business.
 */
export function draftOf(project: Project, members: Member[], tasks: Task[]): ProjectDraft {
  const { type, bill_by: billBy } = project
  const [budgetKind, covers] = BUDGETS[project.budget_by]
  const settings = new Map(project.members.map((member) => [member.user_id, member]))
  const active = new Set(members.map((member) => member.user_id))
  return {
    isNew: false,
    client: project.client,
    name: project.name,
    code: project.code,
    notes: project.notes,
    startsOn: project.starts_on,
    endsOn: project.ends_on,
    type,
    billBys: {
      // Another app can give a fixed fee a rate, and that is then the best start for the same project by the hour.
      time_materials: type === 'time_materials' || (type === 'fixed_fee' && billBy !== 'none') ? billBy : 'project',
      fixed_fee: type === 'fixed_fee' ? billBy : 'none',
      non_billable: 'none',
    },
    rateCents: project.rate_cents || null,
    feeCents: project.fee_cents || null,
    feeSchedule: project.fee_schedule,
    budgetKind,
    covers,
    seconds: project.budget_seconds || null,
    cents: project.budget_cents || null,
    isMonthly: project.budget_is_monthly,
    countsNonBillable: project.budget_includes_non_billable,
    countsExpenses: project.budget_includes_expenses,
    isAlertOn: project.budget_alert_enabled,
    alertPercent: project.budget_alert_percent,
    hadBudget: budgetKind !== 'none',
    hasDroppedBudget: false,
    // What is set for a person must stay open to change when the others have left the business.
    hasPeople: members.length > 1 || billBy === 'person' || project.budget_by === 'person_hours',
    tasks: [
      ...project.tasks.map((task) => ({
        id: task.task_id,
        name: task.name,
        isOn: true,
        isArchived: !task.is_active,
        canBeOn: true,
        billable: task.billable,
        rateCents: task.rate_cents || null,
        followsRate: false,
        seconds: task.budget_seconds,
        cents: task.budget_cents,
      })),
      ...project.removed_tasks.map(({ task_id: id, name }) => {
        // Only the name comes with a task that was taken off. The rest is what the business has for it now.
        const task = tasks.find((each) => each.id === id)
        if (task) return { ...rowOf(task, false), isOn: false }
        return { id, name, isOn: false, isArchived: true, canBeOn: false, billable: true, rateCents: null, followsRate: false, seconds: null, cents: null }
      }),
    ].sort(byName),
    people: [
      ...members.map((member) => ({ ...personOf(member), rateCents: settings.get(member.user_id)?.rate_cents ?? null, seconds: settings.get(member.user_id)?.budget_seconds ?? null })),
      ...project.members
        .filter((member) => !active.has(member.user_id))
        .map((member) => ({ userId: member.user_id, name: member.name, isMe: false, isArchived: true, ownRateCents: null, rateCents: member.rate_cents, seconds: member.budget_seconds })),
    ],
  }
}

/**
 * Says where the rate of an hour comes from, for the type that is chosen.
 */
export function billByOf(draft: ProjectDraft): BillBy {
  return draft.billBys[draft.type]
}

/**
 * Says what gets a number of its own. Money has no budget for each person.
 */
export function coversOf(draft: ProjectDraft): Covers {
  return draft.budgetKind === 'money' && draft.covers === 'person' ? 'project' : draft.covers
}

/**
 * Makes the one value that the server keeps out of the two choices about the budget.
 */
export function budgetByOf(draft: ProjectDraft): BudgetBy {
  const covers = coversOf(draft)
  if (draft.budgetKind === 'none') return 'none'
  if (draft.budgetKind === 'hours') return `${covers}_hours`
  return covers === 'task' ? 'task_fees' : 'project_fees'
}

/**
 * Says whether a task has a billable switch: never on a project that nobody pays for.
 */
export function asksBillable(draft: ProjectDraft): boolean {
  return draft.type !== 'non_billable'
}

/**
 * Says whether tasks, or people, are where the rates are typed. A fixed fee can have them too, from another app, and
 * this form then keeps them without showing them.
 */
export function asksRateFor(draft: ProjectDraft, who: 'task' | 'person'): boolean {
  return draft.type === 'time_materials' && billByOf(draft) === who
}

/**
 * Says what a budget for each task or each person asks for, or null when it asks nothing there.
 */
export function asksBudgetFor(draft: ProjectDraft, who: 'task' | 'person'): 'seconds' | 'cents' | null {
  if (draft.budgetKind === 'none' || coversOf(draft) !== who) return null
  return draft.budgetKind === 'hours' ? 'seconds' : 'cents'
}

/**
 * Says whether a budget can be counted in money, which takes hours with a rate. This form gives a fixed fee none, but
 * another app can.
 */
export function offersMoney(draft: ProjectDraft): boolean {
  return draft.type === 'time_materials' || billByOf(draft) !== 'none'
}

/**
 * Chooses how the client pays. A type without rates has nothing to count in money, so it takes such a budget away.
 */
export function chooseType(draft: ProjectDraft, type: ProjectType): ProjectDraft {
  const next = { ...draft, type }
  if (draft.hasDroppedBudget && offersMoney(next)) return { ...next, budgetKind: 'money', hasDroppedBudget: false }
  if (draft.budgetKind === 'money' && !offersMoney(next)) return { ...next, budgetKind: 'none', hasDroppedBudget: true }
  return next
}

/**
 * Chooses where the rate of an hour comes from.
 */
export function chooseBillBy(draft: ProjectDraft, billBy: BillBy): ProjectDraft {
  return { ...draft, billBys: { ...draft.billBys, [draft.type]: billBy } }
}

/**
 * Chooses what the budget is counted in. The first budget of a project comes with the email, and counts all time.
 */
export function chooseBudget(draft: ProjectDraft, budgetKind: BudgetKind): ProjectDraft {
  const next = { ...draft, budgetKind, hasDroppedBudget: false }
  if (budgetKind === 'none' || draft.hadBudget) return next
  return { ...next, hadBudget: true, isAlertOn: true, countsNonBillable: true }
}

/**
 * Changes one task of the list.
 */
export function changeTask(draft: ProjectDraft, id: number, changes: Partial<TaskRow>): ProjectDraft {
  return { ...draft, tasks: draft.tasks.map((task) => (task.id === id ? { ...task, ...changes } : task)) }
}

/**
 * Puts a task of the business on the project: at the end of the list, or where it stands when it is in the list.
 */
export function addTask(draft: ProjectDraft, task: Task): ProjectDraft {
  if (draft.tasks.some((row) => row.id === task.id)) return changeTask(draft, task.id, { isOn: true })
  return { ...draft, tasks: [...draft.tasks, rowOf(task, draft.isNew)] }
}

/** A number of a task or a person, taken apart. */
interface RowKey {
  who: 'task' | 'person'
  id: number
  part: 'rate' | 'seconds' | 'cents'
}

/**
 * Takes the key of a cell apart, or returns null for a field that is not in a list.
 */
function rowKey(key: string): RowKey | null {
  const found = /^(task|person)\.(\d+)\.(rate|seconds|cents)$/.exec(key)
  return found && { who: found[1] as RowKey['who'], id: Number(found[2]), part: found[3] as RowKey['part'] }
}

/**
 * Returns what a field of the form holds.
 */
export function numberAt(draft: ProjectDraft, key: NumberKey): number | null {
  const cell = rowKey(key)
  if (cell?.who === 'task') {
    const task = draft.tasks.find((row) => row.id === cell.id)
    if (!task) return null
    if (cell.part === 'rate') return task.followsRate ? draft.rateCents : task.rateCents
    return task[cell.part]
  }
  if (cell) {
    const person = draft.people.find((row) => row.userId === cell.id)
    return (cell.part === 'rate' ? person?.rateCents : person?.seconds) ?? null
  }
  if (key === 'rate') return draft.rateCents
  if (key === 'fee') return draft.feeCents
  if (key === 'hours') return draft.seconds
  if (key === 'amount') return draft.cents
  return draft.alertPercent
}

/**
 * Puts a number in a field of the form. A rate that is typed for a task, also an empty one, is its own from then on.
 */
export function withNumber(draft: ProjectDraft, key: NumberKey, value: number | null): ProjectDraft {
  const cell = rowKey(key)
  if (cell?.who === 'task') return changeTask(draft, cell.id, cell.part === 'rate' ? { rateCents: value, followsRate: false } : { [cell.part]: value })
  if (cell) {
    const part = cell.part === 'rate' ? 'rateCents' : 'seconds'
    return { ...draft, people: draft.people.map((row) => (row.userId === cell.id ? { ...row, [part]: value } : row)) }
  }
  if (key === 'rate') return { ...draft, rateCents: value }
  if (key === 'fee') return { ...draft, feeCents: value }
  if (key === 'hours') return { ...draft, seconds: value }
  if (key === 'amount') return { ...draft, cents: value }
  return { ...draft, alertPercent: value }
}

/**
 * Lists the fields the form shows now. Only these are checked, and only these can show a message.
 */
export function shownFields(draft: ProjectDraft): Set<FieldKey> {
  const shown = new Set<FieldKey>(['client', 'name', 'code', 'notes', 'starts', 'ends', 'type', 'budget', 'tasks'])
  if (draft.type === 'time_materials') shown.add('billBy')
  if (draft.type === 'time_materials' && billByOf(draft) === 'project') shown.add('rate')
  if (draft.type === 'fixed_fee') shown.add('fee')
  if (draft.budgetKind !== 'none') {
    shown.add('covers')
    if (coversOf(draft) === 'project') shown.add(draft.budgetKind === 'hours' ? 'hours' : 'amount')
    if (draft.isAlertOn) shown.add('percent')
  }
  const taskBudget = asksBudgetFor(draft, 'task')
  for (const task of draft.tasks) {
    if (!task.isOn) continue
    if (asksRateFor(draft, 'task') && task.billable) shown.add(`task.${task.id}.rate`)
    if (taskBudget === 'seconds' || (taskBudget === 'cents' && task.billable)) shown.add(`task.${task.id}.${taskBudget}`)
  }
  for (const person of draft.people) {
    if (asksRateFor(draft, 'person')) shown.add(`person.${person.userId}.rate`)
    if (asksBudgetFor(draft, 'person')) shown.add(`person.${person.userId}.seconds`)
  }
  return shown
}

/**
 * Says what is wrong with a number as it stands in its field, without looking at the rest of the form. `unreadable`
 * has what the fields say about text that is no number.
 */
export function numberProblem(draft: ProjectDraft, key: NumberKey, unreadable: Problems): string | null {
  const value = numberAt(draft, key)
  const part = rowKey(key)?.part ?? key
  if (key === 'percent') return unreadable.percent ? BAD_PERCENT : null
  if (key === 'fee') return unreadable.fee || (value !== null && (value < 0 || value > MAX_CENTS)) ? BAD_FEE : null
  if (unreadable[key]) return unreadable[key]
  if (value === null) return null
  if (part === 'rate') return value < 0 || value > MAX_RATE_CENTS ? RATE_LIMIT : null
  return value > (part === 'hours' || part === 'seconds' ? MAX_BUDGET_SECONDS : MAX_CENTS) ? BUDGET_TOO_LARGE : null
}

/**
 * Says whether a field can hold a number.
 */
function isNumberKey(key: FieldKey): key is NumberKey {
  return rowKey(key) !== null || key === 'rate' || key === 'fee' || key === 'hours' || key === 'amount' || key === 'percent'
}

/**
 * Cleans up after a change that took fields off the form. What could not be saved there can no longer be put right, so
 * such a field goes back to what it started with.
 */
export function settle(before: ProjectDraft, after: ProjectDraft, start: ProjectDraft, unreadable: Problems): Omit<FormState, 'problems'> {
  const shown = shownFields(after)
  let draft = after
  const left: Problems = { ...unreadable }
  for (const key of shownFields(before)) {
    if (shown.has(key) || !isNumberKey(key)) continue
    const isBad = numberProblem(before, key, unreadable) !== null || (key === 'percent' && !before.alertPercent)
    delete left[key]
    if (!isBad) continue
    draft = withNumber(draft, key, numberAt(start, key))
    const cell = rowKey(key)
    if (cell?.who === 'task' && cell.part === 'rate') {
      const row = start.tasks.find((task) => task.id === cell.id)
      if (row) draft = changeTask(draft, cell.id, { rateCents: row.rateCents, followsRate: row.followsRate })
    }
  }
  return { draft, unreadable: left }
}

/**
 * Adds up the budget of the tasks or the people that are on screen. A blank one counts as nothing, and so does an
 * archived task, because the server leaves it out of the budget as well.
 */
export function budgetTotal(draft: ProjectDraft, who: 'task' | 'person'): number {
  const part = asksBudgetFor(draft, who)
  let total = 0
  for (const key of shownFields(draft)) {
    const cell = rowKey(key)
    if (cell?.who === who && cell.part === part && !(who === 'task' && draft.tasks.some((task) => task.id === cell.id && task.isArchived))) total += numberAt(draft, key as NumberKey) ?? 0
  }
  return total
}

/**
 * Checks the whole form, with the rules and the words of the server. `start` is the form as it was opened.
 */
export function checkProject(draft: ProjectDraft, start: ProjectDraft, unreadable: Problems = {}): Problems {
  const problems: Problems = {}
  const shown = shownFields(draft)
  for (const key of shown) {
    const wrong = isNumberKey(key) ? numberProblem(draft, key, unreadable) : null
    if (wrong) problems[key] = wrong
  }

  // The server counts characters, and `length` would count some of them twice.
  const size = (text: string) => [...text.trim()].length
  if (!draft.client) problems.client = 'Choose a client.'
  if (!draft.name.trim()) problems.name = 'Give the project a name.'
  else if (size(draft.name) > MAX_NAME) problems.name = 'This name is too long.'
  if (size(draft.code) > MAX_CODE) problems.code = `Use at most ${MAX_CODE} characters.`
  if ([...draft.notes].length > MAX_NOTES) problems.notes = 'These notes are too long.'
  if (draft.startsOn && draft.endsOn && draft.endsOn < draft.startsOn) problems.ends = 'The end date is before the start date.'

  if (draft.budgetKind === 'money' && draft.type === 'time_materials' && billByOf(draft) === 'none') problems.budget = 'A budget in money needs a rate. Choose where the rate comes from.'
  if (shown.has('hours') && !draft.seconds) problems.hours ??= 'Type how many hours the budget is.'
  // A fixed fee is a budget in money by itself, and then an amount of its own is not needed.
  if (shown.has('amount') && !draft.cents && !(draft.type === 'fixed_fee' && draft.feeCents)) problems.amount ??= 'Type how much the budget is.'
  if (shown.has('percent') && !draft.alertPercent) problems.percent = BAD_PERCENT

  // A project whose tasks were all archived in the business can be saved as it is.
  const wasTakenOff = start.tasks.some((task) => task.isOn && !draft.tasks.find((row) => row.id === task.id)?.isOn)
  const hasTask = draft.tasks.some((task) => task.isOn && !task.isArchived)
  if (!hasTask && (draft.isNew || wasTakenOff)) problems.tasks = 'Pick at least one task.'

  const covers = coversOf(draft)
  if (draft.budgetKind !== 'none' && covers !== 'project' && !problems.tasks) {
    const part = asksBudgetFor(draft, covers)
    const cells = [...shown].filter((key) => rowKey(key)?.who === covers && rowKey(key)?.part === part) as NumberKey[]
    if (cells.every((key) => numberAt(draft, key) === null && !unreadable[key])) problems.covers = 'Give at least one of them a number, or choose No budget.'
  }
  return problems
}

/**
 * Returns everything that is saved of the form. What the form does not show is in it too, because the server replaces
 * the whole project. It must only be used for a form that has a client.
 */
export function inputOf(draft: ProjectDraft): ProjectInput {
  const billBy = billByOf(draft)
  const budgetBy = budgetByOf(draft)
  return {
    client_id: draft.client?.id ?? 0,
    name: draft.name.trim(),
    code: draft.code.trim(),
    notes: draft.notes,
    starts_on: draft.startsOn,
    ends_on: draft.endsOn,
    type: draft.type,
    bill_by: billBy,
    rate_cents: draft.rateCents ?? 0,
    fee_cents: draft.feeCents ?? 0,
    fee_schedule: draft.feeSchedule,
    budget_by: budgetBy,
    budget_seconds: draft.seconds ?? 0,
    budget_cents: draft.cents ?? 0,
    budget_is_monthly: draft.isMonthly,
    budget_includes_non_billable: draft.type === 'non_billable' || draft.countsNonBillable,
    budget_includes_expenses: budgetBy === 'project_fees' && draft.countsExpenses,
    // A budget that was chosen here and taken away again leaves no email behind.
    budget_alert_enabled: budgetBy === 'none' && draft.hadBudget ? false : draft.isAlertOn,
    budget_alert_percent: draft.alertPercent ?? USUAL_PERCENT,
    tasks: draft.tasks
      .filter((task) => task.isOn)
      .map((task) => {
        const usesProjectRate = task.followsRate && task.billable && billBy === 'task'
        return { task_id: task.id, billable: task.billable, rate_cents: (usesProjectRate ? draft.rateCents : task.rateCents) ?? 0, budget_seconds: task.seconds, budget_cents: task.cents }
      }),
    members: draft.people.filter((person) => person.rateCents !== null || person.seconds !== null).map((person) => ({ user_id: person.userId, rate_cents: person.rateCents, budget_seconds: person.seconds })),
  }
}

/**
 * Says whether leaving the form would lose something. Text that is no number is something too.
 */
export function hasChanges(start: ProjectDraft, draft: ProjectDraft, unreadable: Problems): boolean {
  return Object.keys(unreadable).length > 0 || JSON.stringify(inputOf(start)) !== JSON.stringify(inputOf(draft))
}

/**
 * Returns the part of the form that decides what an hour is worth, to count with before it is saved.
 */
export function ratesOf(draft: ProjectDraft): UnsavedRates {
  const { type, bill_by, rate_cents, tasks, members } = inputOf(draft)
  return {
    type,
    bill_by,
    rate_cents,
    tasks: tasks.map(({ task_id, billable, rate_cents: rate }) => ({ task_id, billable, rate_cents: rate })),
    members: members.map(({ user_id, rate_cents: rate }) => ({ user_id, rate_cents: rate })),
  }
}

/**
 * Says whether an hour is worth something else than before. Only what counts is compared: a rate for each task is
 * nothing while the whole project has one.
 */
export function pricesDiffer(start: ProjectDraft, draft: ProjectDraft): boolean {
  const billBy = billByOf(draft)
  if (draft.type !== start.type || billBy !== billByOf(start)) return true
  if (billBy === 'project' && (draft.rateCents ?? 0) !== (start.rateCents ?? 0)) return true
  if (billBy === 'person') {
    const before = new Map(start.people.map((person) => [person.userId, person.rateCents ?? person.ownRateCents]))
    if (draft.people.some((person) => (person.rateCents ?? person.ownRateCents) !== before.get(person.userId))) return true
  }
  if (!asksBillable(draft)) return false
  return draft.tasks.some((task) => {
    const before = start.tasks.find((row) => row.id === task.id)
    if (!before?.isOn || !task.isOn) return false
    return task.billable !== before.billable || (billBy === 'task' && task.billable && (task.rateCents ?? 0) !== (before.rateCents ?? 0))
  })
}

/**
 * Says whether the server can count with the rates on screen. It needs a task, and a number in each field.
 */
export function canCount(draft: ProjectDraft, unreadable: Problems): boolean {
  if (!draft.tasks.some((task) => task.isOn && !task.isArchived)) return false
  return [...shownFields(draft)].every((key) => (key !== 'rate' && rowKey(key)?.part !== 'rate') || numberProblem(draft, key as NumberKey, unreadable) === null)
}

/**
 * Returns what an hour costs by the rate in a field. A person without a rate for this project has their own, and null
 * is a rate that nobody here knows.
 */
export function hourlyRateAt(draft: ProjectDraft, key: NumberKey): number | null {
  const cell = rowKey(key)
  if (cell?.who !== 'person') return numberAt(draft, key) ?? 0
  return numberAt(draft, key) ?? draft.people.find((person) => person.userId === cell.id)?.ownRateCents ?? null
}

/**
 * Returns the saved rate of a field that has another one now, or null. It is null too where the saved rate was not in
 * use, because then no hour had it.
 */
export function rateBefore(start: ProjectDraft, draft: ProjectDraft, key: NumberKey): number | null {
  if (start.isNew || !shownFields(start).has(key)) return null
  const before = hourlyRateAt(start, key)
  return before === hourlyRateAt(draft, key) ? null : before
}

/**
 * Says what a message is about, so that it goes away when that changes and stays when something else does.
 */
function subjectOf(draft: ProjectDraft, key: FieldKey): unknown {
  if (isNumberKey(key)) return key === 'amount' ? [draft.cents, draft.feeCents] : numberAt(draft, key)
  switch (key) {
    case 'client':
      return draft.client?.id
    case 'name':
      // One client cannot have two projects with one name, and another client can.
      return [draft.name, draft.client?.id]
    case 'code':
      return draft.code
    case 'notes':
      return draft.notes
    case 'starts':
    case 'ends':
      return [draft.startsOn, draft.endsOn]
    case 'type':
      return draft.type
    case 'billBy':
      return billByOf(draft)
    case 'budget':
      return [draft.budgetKind, draft.type, billByOf(draft)]
    case 'covers':
      return [draft.budgetKind, draft.covers, draft.tasks.map((task) => [task.isOn, task.seconds, task.cents]), draft.people.map((person) => person.seconds)]
    case 'tasks':
      return draft.tasks.map((task) => task.isOn)
  }
}

/**
 * Keeps the messages that are still about what is on screen after a change.
 */
export function keepProblems(problems: Problems, before: ProjectDraft, after: ProjectDraft): Problems {
  const shown = shownFields(after)
  return Object.fromEntries(Object.entries(problems).filter(([key]) => shown.has(key as FieldKey) && JSON.stringify(subjectOf(before, key as FieldKey)) === JSON.stringify(subjectOf(after, key as FieldKey))))
}

/**
 * Finds the field that a message of the server belongs to. A place in a list counts the rows that were sent.
 */
function fieldOf(name: string, sent: ProjectInput): FieldKey | null {
  const [list, place, part] = name.split('.')
  if (part === undefined) return SERVER_FIELDS[name] ?? null
  const cell = part === 'rate_cents' ? 'rate' : part === 'budget_seconds' ? 'seconds' : part === 'budget_cents' ? 'cents' : null
  const task = list === 'tasks' ? sent.tasks[Number(place)] : undefined
  if (task) return cell ? `task.${task.task_id}.${cell}` : 'tasks'
  const member = list === 'members' ? sent.members[Number(place)] : undefined
  return member && cell && cell !== 'cents' ? `person.${member.user_id}.${cell}` : null
}

/** Why a save was refused: at the fields, and above the buttons for what is about no field on screen. */
export interface Refusal {
  problems: Problems
  message: string
}

/**
 * Sorts out why a project could not be saved.
 */
export function refusalOf(error: unknown, draft: ProjectDraft, sent: ProjectInput): Refusal {
  const problems: Problems = {}
  const rest: string[] = []
  const shown = shownFields(draft)
  for (const [name, text] of Object.entries(error instanceof ApiError ? error.fields : {})) {
    const key = fieldOf(name, sent)
    if (key && shown.has(key)) problems[key] ??= text
    else if (!rest.includes(text)) rest.push(text)
  }
  if (Object.keys(problems).length + rest.length > 0) return { problems, message: rest.join(' ') }
  return { problems, message: [errorMessage(error), timerOwners(error)].filter(Boolean).join(' ') }
}

/**
 * Says who started the timers that keep a task on the project, or nothing when the error is about something else.
 */
function timerOwners(error: unknown): string {
  if (!(error instanceof ApiError) || error.code !== 'timer_running' || !Array.isArray(error.details.timers)) return ''
  const timers = error.details.timers as Array<{ user?: { name?: string } }>
  const people = [...new Set(timers.map((timer) => decodeEntities(timer.user?.name)).filter(Boolean))]
  return people.length > 0 ? `${joinWords(people)} started it.` : ''
}
