//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import type { ProjectInput } from '../../api/projects'
import { projectFixture, projectTaskFixture, taskFixture } from '../../api/testing'
import type { BillBy, BudgetBy, Project, ProjectType } from '../../api/types'
import { ApiError } from '../../lib/api'
import { parseDuration } from '../../lib/duration'
import { JANE_MEMBER, PRIYA_MEMBER, SAM_MEMBER } from '../more/testData'
import {
  addTask,
  asksBillable,
  asksBudgetFor,
  asksRateFor,
  billByOf,
  budgetByOf,
  budgetTotal,
  canCount,
  changeTask,
  checkProject,
  chooseBillBy,
  chooseBudget,
  chooseType,
  coversOf,
  draftOf,
  hasChanges,
  hourlyRateAt,
  inputOf,
  keepProblems,
  newProject,
  numberAt,
  numberProblem,
  offersMoney,
  pricesDiffer,
  rateBefore,
  ratesOf,
  refusalOf,
  settle,
  shownFields,
  withNumber,
  type Covers,
  type NumberKey,
  type Problems,
  type ProjectDraft,
} from './projectDraft'
import { ADVICE, CONSULTING, DESIGN, TRAVEL } from './testData'

const SOLO = [JANE_MEMBER]
const TEAM = [JANE_MEMBER, SAM_MEMBER, PRIYA_MEMBER]
const TASKS = [TRAVEL, DESIGN, CONSULTING, ADVICE]
const ACME = { id: 12, name: 'Acme Studio' }

/** A new project that could be saved as it is. */
function ready(members = SOLO): ProjectDraft {
  return { ...newProject(members, TASKS, ACME), name: 'Website refresh' }
}

/** A saved project in the form, and unchanged. */
function opened(project: Partial<Project> = {}, members = SOLO): ProjectDraft {
  return draftOf(projectFixture(project), members, TASKS)
}

/** What a saved project looks like when all of it is sent back. */
function asInput(project: Project): ProjectInput {
  const { client, tasks, members, notes, name, code, starts_on, ends_on, type, bill_by, rate_cents, fee_cents, fee_schedule, budget_by, budget_seconds, budget_cents, ...rest } = project
  return {
    client_id: client.id,
    name,
    code,
    notes,
    starts_on,
    ends_on,
    type,
    bill_by,
    rate_cents,
    fee_cents,
    fee_schedule,
    budget_by,
    budget_seconds,
    budget_cents,
    budget_is_monthly: rest.budget_is_monthly,
    budget_includes_non_billable: rest.budget_includes_non_billable,
    budget_includes_expenses: rest.budget_includes_expenses,
    budget_alert_enabled: rest.budget_alert_enabled,
    budget_alert_percent: rest.budget_alert_percent,
    tasks: tasks.map((task) => ({ task_id: task.task_id, billable: task.billable, rate_cents: task.rate_cents, budget_seconds: task.budget_seconds, budget_cents: task.budget_cents })),
    members: members.map((member) => ({ user_id: member.user_id, rate_cents: member.rate_cents, budget_seconds: member.budget_seconds })),
  }
}

describe('newProject', () => {
  it('is hourly at the rate of the owner, without a budget, and with the tasks of every new project', () => {
    expect(inputOf(ready([{ ...SAM_MEMBER }, JANE_MEMBER]))).toEqual({
      client_id: 12,
      name: 'Website refresh',
      code: '',
      notes: '',
      starts_on: '',
      ends_on: '',
      type: 'time_materials',
      bill_by: 'project',
      rate_cents: 9500,
      fee_cents: 0,
      fee_schedule: 'single',
      budget_by: 'none',
      budget_seconds: 0,
      budget_cents: 0,
      budget_is_monthly: false,
      budget_includes_non_billable: true,
      budget_includes_expenses: false,
      budget_alert_enabled: false,
      budget_alert_percent: 80,
      tasks: [
        { task_id: 31, billable: true, rate_cents: 12000, budget_seconds: null, budget_cents: null },
        { task_id: 32, billable: true, rate_cents: 0, budget_seconds: null, budget_cents: null },
      ],
      members: [],
    })
  })

  it('leaves the rate blank for an owner without one', () => {
    const draft = newProject([{ ...JANE_MEMBER, default_rate_cents: 0 }], TASKS)
    expect(draft.rateCents).toBeNull()
    expect(inputOf(draft).rate_cents).toBe(0)
  })

  it('can start without tasks', () => {
    expect(newProject(SOLO, [TRAVEL]).tasks).toEqual([])
    expect(checkProject({ ...newProject(SOLO, []), client: ACME, name: 'A' }, newProject(SOLO, []))).toEqual({ tasks: 'Pick at least one task.' })
  })

  it('has people only when there is more than one', () => {
    expect(newProject(SOLO, TASKS).hasPeople).toBe(false)
    expect(newProject(TEAM, TASKS).hasPeople).toBe(true)
  })
})

describe('what the client pays', () => {
  it.each<[string, ProjectType, BillBy | null, BillBy]>([
    ['hourly with one rate', 'time_materials', 'project', 'project'],
    ['hourly with a rate per task', 'time_materials', 'task', 'task'],
    ['hourly with a rate per person', 'time_materials', 'person', 'person'],
    ['a fixed fee', 'fixed_fee', null, 'none'],
    ['not billed', 'non_billable', null, 'none'],
  ])('sends %s, and keeps the amounts that are not on screen', (_, type, billBy, sent) => {
    let draft = withNumber(withNumber(withNumber(ready(TEAM), 'fee', 450000), 'task.32.rate', 7000), 'person.8.rate', 8800)
    if (billBy) draft = chooseBillBy(draft, billBy)
    const input = inputOf(chooseType(draft, type))
    expect(input).toMatchObject({ type, bill_by: sent, rate_cents: 9500, fee_cents: 450000, members: [{ user_id: 8, rate_cents: 8800, budget_seconds: null }] })
    expect(input.tasks.map((task) => task.rate_cents)).toEqual([12000, 7000])
  })

  it('has every rate and the fee back when the type is', () => {
    const draft = withNumber(withNumber(chooseBillBy(ready(), 'task'), 'task.31.rate', 13000), 'fee', 99)
    const back = chooseType(chooseType(chooseType(draft, 'fixed_fee'), 'non_billable'), 'time_materials')
    expect(back).toEqual(draft)
  })

  it('starts a task without a rate with the rate of the whole project, until it gets its own', () => {
    let draft = withNumber(chooseBillBy(ready(), 'task'), 'rate', 10000)
    expect(numberAt(draft, 'task.31.rate')).toBe(12000)
    expect(numberAt(draft, 'task.32.rate')).toBe(10000)
    expect(inputOf(draft).tasks.map((task) => task.rate_cents)).toEqual([12000, 10000])
    draft = withNumber(draft, 'task.32.rate', null)
    expect(numberAt(draft, 'task.32.rate')).toBeNull()
    expect(inputOf(draft).tasks[1].rate_cents).toBe(0)
  })

  it('takes the rate of a task away with its switch, and brings it back', () => {
    const draft = withNumber(chooseBillBy(ready(), 'task'), 'task.31.rate', 7700)
    const off = changeTask(draft, 31, { billable: false })
    expect(shownFields(off).has('task.31.rate')).toBe(false)
    expect(inputOf(off).tasks[0]).toMatchObject({ billable: false, rate_cents: 7700 })
    expect(numberAt(changeTask(off, 31, { billable: true }), 'task.31.rate')).toBe(7700)
  })

  it('gives no rate of the project to a task that is not billable or not asked for a rate', () => {
    const draft = changeTask(ready(), 32, { billable: false })
    expect(inputOf(chooseBillBy(draft, 'task')).tasks[1].rate_cents).toBe(0)
    expect(inputOf(ready()).tasks[1].rate_cents).toBe(0)
  })

  it('asks for the rates where they belong', () => {
    const byTask = chooseBillBy(ready(TEAM), 'task')
    expect([asksRateFor(byTask, 'task'), asksRateFor(byTask, 'person')]).toEqual([true, false])
    expect(asksRateFor(chooseType(byTask, 'fixed_fee'), 'task')).toBe(false)
    expect(asksBillable(byTask)).toBe(true)
    expect(asksBillable(chooseType(byTask, 'non_billable'))).toBe(false)
  })
})

describe('the budget', () => {
  it.each<['hours' | 'money', Covers, BudgetBy]>([
    ['hours', 'project', 'project_hours'],
    ['hours', 'task', 'task_hours'],
    ['hours', 'person', 'person_hours'],
    ['money', 'project', 'project_fees'],
    ['money', 'task', 'task_fees'],
    ['money', 'person', 'project_fees'],
  ])('makes one value of %s for each %s', (kind, covers, budgetBy) => {
    const draft = { ...chooseBudget(ready(TEAM), kind), covers, seconds: 3600, cents: 5000 }
    expect(budgetByOf(draft)).toBe(budgetBy)
    // The number that is not asked for is kept.
    expect(inputOf(draft)).toMatchObject({ budget_by: budgetBy, budget_seconds: 3600, budget_cents: 5000 })
  })

  it('brings each person back when the hours are', () => {
    const draft = { ...chooseBudget(ready(TEAM), 'hours'), covers: 'person' as const }
    expect(coversOf(chooseBudget(draft, 'money'))).toBe('project')
    expect(coversOf(chooseBudget(chooseBudget(draft, 'money'), 'hours'))).toBe('person')
  })

  it.each([
    ['30', 108000],
    ['1:30', 5400],
    ['1.5', 5400],
    ['90m', 5400],
  ])('sends %s as %i seconds', (typed, seconds) => {
    expect(inputOf(withNumber(chooseBudget(ready(), 'hours'), 'hours', parseDuration(typed))).budget_seconds).toBe(seconds)
  })

  it('takes 1,200 hours, and not more than 100,000', () => {
    const draft = chooseBudget(ready(), 'hours')
    expect(checkProject(withNumber(draft, 'hours', 1200 * 3600), draft)).toEqual({})
    expect(checkProject(withNumber(draft, 'hours', 100_000 * 3600), draft)).toEqual({})
    expect(checkProject(withNumber(draft, 'hours', 100_000 * 3600 + 1), draft)).toEqual({ hours: 'This budget is too large.' })
  })

  it('tells blank from nothing for a task, and adds up what is typed', () => {
    let draft: ProjectDraft = { ...chooseBudget(ready(), 'hours'), covers: 'task' }
    expect(budgetTotal(draft, 'task')).toBe(0)
    draft = withNumber(withNumber(draft, 'task.31.seconds', 0), 'task.32.seconds', 5400)
    expect(budgetTotal(draft, 'task')).toBe(5400)
    expect(inputOf(draft).tasks.map((task) => task.budget_seconds)).toEqual([0, 5400])
    draft = withNumber(draft, 'task.31.seconds', null)
    expect(inputOf(draft).tasks.map((task) => task.budget_seconds)).toEqual([null, 5400])
  })

  it('leaves an archived task out of the sum, as the server does, and still sends its hours', () => {
    const stored = projectFixture({ budget_by: 'task_hours', tasks: [projectTaskFixture({ budget_seconds: 3600 }), projectTaskFixture({ task_id: 35, name: 'Printing', is_active: false, budget_seconds: 7200 })] })
    const draft = draftOf(stored, SOLO, TASKS)
    expect(budgetTotal(draft, 'task')).toBe(3600)
    expect(inputOf(draft).tasks.map((task) => task.budget_seconds)).toEqual([3600, 7200])
  })

  it('tells blank from nothing for a person', () => {
    const draft: ProjectDraft = { ...chooseBudget(ready(TEAM), 'hours'), covers: 'person' }
    const typed = withNumber(withNumber(draft, 'person.7.seconds', 0), 'person.8.seconds', 7200)
    expect(budgetTotal(typed, 'person')).toBe(7200)
    expect(inputOf(typed).members).toEqual([
      { user_id: 7, rate_cents: null, budget_seconds: 0 },
      { user_id: 8, rate_cents: null, budget_seconds: 7200 },
    ])
  })

  it('has amounts only for billable tasks, and hours for every task', () => {
    const money: ProjectDraft = { ...chooseBudget(changeTask(ready(), 32, { billable: false }), 'money'), covers: 'task' }
    expect(asksBudgetFor(money, 'task')).toBe('cents')
    expect(shownFields(money).has('task.31.cents')).toBe(true)
    expect(shownFields(money).has('task.32.cents')).toBe(false)
    expect(budgetTotal(withNumber(withNumber(money, 'task.31.cents', 100), 'task.32.cents', 900), 'task')).toBe(100)
    expect(shownFields(chooseBudget(money, 'hours')).has('task.32.seconds')).toBe(true)
  })

  it('takes a budget in money away with the hourly rate, says so, and brings it back', () => {
    const draft = withNumber(chooseBudget(ready(), 'money'), 'amount', 600000)
    const fixed = chooseType(draft, 'fixed_fee')
    expect(fixed).toMatchObject({ budgetKind: 'none', hasDroppedBudget: true })
    expect(inputOf(fixed)).toMatchObject({ budget_by: 'none', budget_cents: 600000, budget_alert_enabled: false })
    expect(chooseType(chooseType(fixed, 'non_billable'), 'time_materials')).toEqual(draft)
    expect(chooseBudget(fixed, 'hours').hasDroppedBudget).toBe(false)
    expect(chooseType(chooseBudget(fixed, 'hours'), 'time_materials').budgetKind).toBe('hours')
  })

  it('offers money where hours have a rate', () => {
    expect(offersMoney(ready())).toBe(true)
    expect(offersMoney(chooseType(ready(), 'fixed_fee'))).toBe(false)
    expect(offersMoney(chooseType(ready(), 'non_billable'))).toBe(false)
    expect(offersMoney(opened({ type: 'fixed_fee', bill_by: 'project' }))).toBe(true)
  })

  it('turns the email on with the first budget only', () => {
    const first = chooseBudget(ready(), 'hours')
    expect(inputOf(first)).toMatchObject({ budget_alert_enabled: true, budget_alert_percent: 80, budget_includes_non_billable: true })
    const off = { ...first, isAlertOn: false, countsNonBillable: false }
    expect(inputOf(chooseBudget(off, 'money'))).toMatchObject({ budget_alert_enabled: false, budget_includes_non_billable: false })
    expect(inputOf(chooseBudget(first, 'none')).budget_alert_enabled).toBe(false)
  })

  it('turns it on for a saved project that gets its first budget, and not for one that has a budget', () => {
    expect(inputOf(chooseBudget(opened({ budget_includes_non_billable: false }), 'hours'))).toMatchObject({ budget_alert_enabled: true, budget_includes_non_billable: true })
    expect(inputOf(chooseBudget(opened({ budget_by: 'project_hours', budget_seconds: 3600 }), 'money')).budget_alert_enabled).toBe(false)
  })

  it('always counts all time on a project that is not billed', () => {
    const draft = { ...chooseBudget(ready(), 'hours'), countsNonBillable: false }
    expect(inputOf(chooseType(draft, 'non_billable')).budget_includes_non_billable).toBe(true)
    expect(inputOf(chooseType(chooseType(draft, 'non_billable'), 'time_materials')).budget_includes_non_billable).toBe(false)
  })

  it('counts expenses only for one amount of money', () => {
    const draft = opened({ budget_by: 'project_fees', budget_cents: 100, budget_includes_expenses: true })
    expect(inputOf(draft).budget_includes_expenses).toBe(true)
    expect(inputOf({ ...draft, covers: 'task' }).budget_includes_expenses).toBe(false)
  })
})

describe('draftOf', () => {
  const BILL_BY: Record<ProjectType, BillBy[]> = { time_materials: ['none', 'project', 'task', 'person'], fixed_fee: ['none', 'project', 'task', 'person'], non_billable: ['none'] }
  const BUDGET_BY: BudgetBy[] = ['none', 'project_hours', 'task_hours', 'person_hours', 'project_fees', 'task_fees']

  // Every combination that the server can hold, also those that this form does not offer.
  const combinations = (Object.keys(BILL_BY) as ProjectType[]).flatMap((type) =>
    BILL_BY[type].flatMap((billBy) => BUDGET_BY.filter((budgetBy) => billBy !== 'none' || !budgetBy.endsWith('_fees')).map((budgetBy) => [type, billBy, budgetBy] as const)),
  )

  it.each(combinations)('sends a %s project billed by %s with a budget of %s back as it came', (type, bill_by, budget_by) => {
    const project = projectFixture({
      code: 'WEB-01',
      notes: '  Two\r\nlines ',
      starts_on: '2027-01-04',
      ends_on: '2027-03-31',
      type,
      bill_by,
      budget_by,
      rate_cents: 9500,
      fee_cents: 450000,
      budget_seconds: 108001,
      budget_cents: 600001,
      budget_is_monthly: true,
      budget_includes_non_billable: type === 'non_billable',
      budget_includes_expenses: budget_by === 'project_fees',
      budget_alert_enabled: true,
      budget_alert_percent: 65,
      tasks: [
        projectTaskFixture({ task_id: 31, rate_cents: 12000, budget_seconds: 0, budget_cents: 0 }),
        projectTaskFixture({ task_id: 32, name: 'Design', billable: false, rate_cents: 7000, budget_seconds: 1200, budget_cents: 999 }),
        projectTaskFixture({ task_id: 35, name: 'Printing', rate_cents: 0, is_active: false }),
      ],
      removed_tasks: [{ task_id: 33, name: 'Travel' }],
      members: [
        { user_id: 7, name: 'Jane Baker', rate_cents: 0, budget_seconds: null },
        { user_id: 10, name: 'Lee Moss', rate_cents: null, budget_seconds: 0 },
      ],
    })
    for (const members of [SOLO, TEAM]) {
      const draft = draftOf(project, members, TASKS)
      expect(inputOf(draft)).toEqual(asInput(project))
      expect(hasChanges(draft, draft, {})).toBe(false)
      expect(checkProject(draft, draft)).toEqual({})
    }
  })

  it('keeps what belongs to a budget on a project without one', () => {
    const project = projectFixture({ budget_is_monthly: true, budget_alert_enabled: true, budget_alert_percent: 50, budget_includes_non_billable: false })
    expect(inputOf(draftOf(project, SOLO, TASKS))).toEqual(asInput(project))
  })

  it('keeps an hourly project without a rate as it is until one is chosen', () => {
    const draft = opened({ bill_by: 'none' })
    expect(billByOf(draft)).toBe('none')
    expect(shownFields(draft).has('rate')).toBe(false)
    expect(inputOf(chooseBillBy(draft, 'project')).bill_by).toBe('project')
  })

  it('goes by the hour with the rate that a fixed fee had from another app, and back to what it was', () => {
    const draft = opened({ type: 'fixed_fee', bill_by: 'task', budget_by: 'task_fees' })
    const hourly = chooseType(draft, 'time_materials')
    expect(inputOf(hourly)).toMatchObject({ bill_by: 'task', budget_by: 'task_fees' })
    expect(chooseType(hourly, 'fixed_fee')).toEqual(draft)
  })

  it('goes by one rate when a project gets its first one', () => {
    expect(billByOf(chooseType(opened({ type: 'fixed_fee', bill_by: 'none' }), 'time_materials'))).toBe('project')
    expect(billByOf(chooseType(opened({ type: 'non_billable', bill_by: 'none' }), 'time_materials'))).toBe('project')
  })

  it('lists the tasks in alphabetical order, with those that were taken off', () => {
    const draft = opened({
      tasks: [projectTaskFixture({ task_id: 35, name: 'Printing', is_active: false }), projectTaskFixture({ task_id: 32, name: 'design' })],
      removed_tasks: [
        { task_id: 34, name: 'Advice' },
        { task_id: 99, name: 'Zines' },
      ],
    })
    expect(draft.tasks.map(({ name, isOn, isArchived, canBeOn }) => [name, isOn, isArchived, canBeOn])).toEqual([
      ['Advice', false, false, true],
      ['design', true, false, true],
      ['Printing', true, true, true],
      ['Zines', false, true, false],
    ])
    expect(inputOf(draft).tasks.map((task) => task.task_id)).toEqual([32, 35])
  })

  it('starts a task that comes back with the setting and the rate of the business', () => {
    const draft = changeTask(opened({ removed_tasks: [{ task_id: 34, name: 'Advice' }] }), 34, { isOn: true })
    expect(inputOf(draft).tasks.find((task) => task.task_id === 34)).toEqual({ task_id: 34, billable: true, rate_cents: 9550, budget_seconds: null, budget_cents: null })
  })

  it('does not give a task of a saved project the rate of the whole project', () => {
    expect(numberAt(opened({ bill_by: 'task' }), 'task.32.rate')).toBeNull()
  })

  it('lists somebody who left only with something of their own here', () => {
    const members = [
      { user_id: 8, name: 'Sam Ortiz', rate_cents: 8800, budget_seconds: null },
      { user_id: 10, name: 'Lee Moss', rate_cents: null, budget_seconds: 3600 },
    ]
    expect(opened({ members }, TEAM).people).toEqual([
      { userId: 7, name: 'Jane Baker', isMe: true, isArchived: false, ownRateCents: 9500, rateCents: null, seconds: null },
      { userId: 8, name: 'Sam Ortiz', isMe: false, isArchived: false, ownRateCents: 8000, rateCents: 8800, seconds: null },
      { userId: 9, name: 'Priya Shah', isMe: false, isArchived: false, ownRateCents: 0, rateCents: null, seconds: null },
      { userId: 10, name: 'Lee Moss', isMe: false, isArchived: true, ownRateCents: null, rateCents: null, seconds: 3600 },
    ])
  })

  it('has people for one member when the project needs them', () => {
    expect(opened().hasPeople).toBe(false)
    expect(opened({ bill_by: 'person' }).hasPeople).toBe(true)
    expect(opened({ budget_by: 'person_hours' }).hasPeople).toBe(true)
  })
})

describe('addTask', () => {
  it('puts a task at the end, ticked, with its own setting and rate', () => {
    const draft = addTask(addTask(ready(), ADVICE), TRAVEL)
    expect(draft.tasks.map((task) => task.name)).toEqual(['Consulting', 'design', 'Advice', 'Travel'])
    expect(inputOf(draft).tasks.slice(2)).toEqual([
      { task_id: 34, billable: true, rate_cents: 9550, budget_seconds: null, budget_cents: null },
      { task_id: 33, billable: false, rate_cents: 0, budget_seconds: null, budget_cents: null },
    ])
  })

  it('ticks a task that is in the list, as it was', () => {
    const draft = changeTask(withNumber(ready(), 'task.31.rate', 1), 31, { isOn: false })
    expect(addTask(draft, CONSULTING)).toEqual(changeTask(draft, 31, { isOn: true }))
  })

  it('starts a new task of a new project with the rate of the whole project', () => {
    const draft = addTask(chooseBillBy(ready(), 'task'), taskFixture({ id: 50, name: 'Audit', default_rate_cents: 0 }))
    expect(numberAt(draft, 'task.50.rate')).toBe(9500)
  })
})

describe('checkProject', () => {
  const hours = chooseBudget(ready(TEAM), 'hours')
  const money = chooseBudget(ready(TEAM), 'money')
  const byTask = chooseBillBy(ready(TEAM), 'task')
  const byPerson = chooseBillBy(ready(TEAM), 'person')
  const RATE = 'The rate must be between 0 and 1,000,000.00.'

  it.each<[string, ProjectDraft, Problems, Problems?]>([
    ['nothing filled in', newProject(SOLO, TASKS), { client: 'Choose a client.', name: 'Give the project a name.' }],
    ['a name of spaces', { ...ready(), name: '  ' }, { name: 'Give the project a name.' }],
    ['a long name', { ...ready(), name: 'a'.repeat(101) }, { name: 'This name is too long.' }],
    ['a long code', { ...ready(), code: 'a'.repeat(21) }, { code: 'Use at most 20 characters.' }],
    ['long notes', { ...ready(), notes: 'a'.repeat(5001) }, { notes: 'These notes are too long.' }],
    ['an end before the start', { ...ready(), startsOn: '2027-02-01', endsOn: '2027-01-31' }, { ends: 'The end date is before the start date.' }],
    ['a rate below zero', withNumber(ready(), 'rate', -1), { rate: RATE }],
    ['a rate that is too high', withNumber(ready(), 'rate', 100_000_001), { rate: RATE }],
    ['a rate of a task that is too high', withNumber(byTask, 'task.32.rate', 100_000_001), { 'task.32.rate': RATE }],
    ['a rate of a person below zero', withNumber(byPerson, 'person.8.rate', -500), { 'person.8.rate': RATE }],
    ['a rate that is no amount', ready(), { rate: 'Type an amount, such as 1,200.' }, { rate: 'Type an amount, such as 1,200.' }],
    ['a fee that is no amount', chooseType(ready(), 'fixed_fee'), { fee: 'The fee is not a valid amount.' }, { fee: 'Type an amount, such as 1,200.' }],
    ['a fee that is too high', withNumber(chooseType(ready(), 'fixed_fee'), 'fee', 1_000_000_000_001), { fee: 'The fee is not a valid amount.' }],
    ['no hours', hours, { hours: 'Type how many hours the budget is.' }],
    ['zero hours', withNumber(hours, 'hours', 0), { hours: 'Type how many hours the budget is.' }],
    ['hours that are no time', hours, { hours: 'Type a time such as 30, 1:30 or 90m.' }, { hours: 'Type a time such as 30, 1:30 or 90m.' }],
    ['no amount', money, { amount: 'Type how much the budget is.' }],
    ['a zero amount', withNumber(money, 'amount', 0), { amount: 'Type how much the budget is.' }],
    ['an amount that is too large', withNumber(money, 'amount', 1_000_000_000_001), { amount: 'This budget is too large.' }],
    ['an amount of a task that is too large', withNumber({ ...money, covers: 'task' }, 'task.31.cents', 1_000_000_000_001), { 'task.31.cents': 'This budget is too large.' }],
    ['no hours for any task', { ...hours, covers: 'task' }, { covers: 'Give at least one of them a number, or choose No budget.' }],
    ['no hours for any person', { ...hours, covers: 'person' }, { covers: 'Give at least one of them a number, or choose No budget.' }],
    ['a percentage of zero', withNumber(withNumber(hours, 'hours', 60), 'percent', 0), { percent: 'Use a percentage from 1 to 100.' }],
    ['no percentage', withNumber(withNumber(hours, 'hours', 60), 'percent', null), { percent: 'Use a percentage from 1 to 100.' }],
    ['a percentage of 101', withNumber(hours, 'hours', 60), { percent: 'Use a percentage from 1 to 100.' }, { percent: 'Type a percentage from 0 to 100.' }],
    ['a budget in money without a rate', withNumber(chooseBudget(opened({ bill_by: 'none' }), 'money'), 'amount', 5), { budget: 'A budget in money needs a rate. Choose where the rate comes from.' }],
  ])('says what is wrong with %s', (_, draft, problems, unreadable) => {
    expect(checkProject(draft, draft, unreadable)).toEqual(problems)
  })

  it('takes the longest of everything', () => {
    const draft = withNumber({ ...ready(), name: '😀'.repeat(100), code: 'é'.repeat(20), notes: 'a'.repeat(5000), startsOn: '2027-01-31', endsOn: '2027-01-31' }, 'rate', 100_000_000)
    expect(checkProject(draft, draft)).toEqual({})
  })

  it('takes a budget of nothing for one of the tasks', () => {
    const draft = withNumber({ ...hours, covers: 'task' }, 'task.31.seconds', 0)
    expect(checkProject(draft, draft)).toEqual({})
  })

  it('needs no amount for a fixed fee, which is the budget by itself', () => {
    const draft = opened({ type: 'fixed_fee', bill_by: 'project', fee_cents: 450000, budget_by: 'project_fees' })
    expect(checkProject(draft, draft)).toEqual({})
    expect(checkProject(withNumber(draft, 'fee', null), draft)).toEqual({ amount: 'Type how much the budget is.' })
  })

  it('needs a task that the business still uses', () => {
    const archived = projectTaskFixture({ task_id: 35, name: 'Printing', is_active: false })
    const start = opened({ tasks: [projectTaskFixture(), archived] })
    expect(checkProject(changeTask(start, 31, { isOn: false }), start)).toEqual({ tasks: 'Pick at least one task.' })
    expect(checkProject(changeTask(start, 35, { isOn: false }), start)).toEqual({})
    // All of its tasks were archived in the business, and that must not stop another change.
    const old = opened({ tasks: [archived] })
    expect(checkProject({ ...old, name: 'Another name' }, old)).toEqual({})
  })

  it('says nothing about a field that is not on screen', () => {
    const draft = chooseType(withNumber(ready(), 'rate', -5), 'non_billable')
    expect(checkProject(draft, draft, { rate: 'Type an amount, such as 1,200.' })).toEqual({})
  })
})

describe('settle', () => {
  const start = ready(TEAM)
  const BAD: Problems = { rate: 'Type an amount, such as 1,200.' }

  it('keeps a good number when its field goes away', () => {
    const before = withNumber(start, 'rate', 7000)
    const after = chooseType(before, 'fixed_fee')
    expect(settle(before, after, start, {})).toEqual({ draft: after, unreadable: {} })
  })

  it('puts the first number back where the text was no number, so that none is lost', () => {
    const before = withNumber(start, 'rate', null)
    const { draft, unreadable } = settle(before, chooseType(before, 'fixed_fee'), start, BAD)
    expect(draft.rateCents).toBe(9500)
    expect(unreadable).toEqual({})
  })

  it.each<[NumberKey, number | null, ProjectDraft, (draft: ProjectDraft) => ProjectDraft, number | null]>([
    ['rate', -5, start, (draft) => chooseBillBy(draft, 'task'), 9500],
    ['task.31.rate', -5, chooseBillBy(start, 'task'), (draft) => changeTask(draft, 31, { isOn: false }), 12000],
    ['task.32.rate', -5, chooseBillBy(start, 'task'), (draft) => changeTask(draft, 32, { billable: false }), 9500],
    ['person.8.rate', -5, chooseBillBy(start, 'person'), (draft) => chooseBillBy(draft, 'project'), null],
    ['percent', 0, chooseBudget(start, 'hours'), (draft) => ({ ...draft, isAlertOn: false }), 80],
    ['percent', 55, chooseBudget(start, 'hours'), (draft) => ({ ...draft, isAlertOn: false }), 55],
  ])('leaves no %s of %s behind that could not be saved', (key, value, before, hide, expected) => {
    const typed = withNumber(before, key, value)
    expect(numberAt(settle(typed, hide(typed), start, {}).draft, key)).toBe(expected)
  })

  it('leaves a field alone that stays on screen', () => {
    const before = withNumber(start, 'rate', null)
    const after = { ...before, name: 'Other' }
    expect(settle(before, after, start, BAD)).toEqual({ draft: after, unreadable: BAD })
  })
})

describe('numberProblem', () => {
  it('has nothing against a blank field before the form is checked', () => {
    const draft = chooseBudget(withNumber(ready(), 'rate', null), 'hours')
    for (const key of ['rate', 'hours', 'fee', 'amount'] as const) expect(numberProblem(draft, key, {})).toBeNull()
  })
})

describe('hasChanges', () => {
  const start = opened({ tasks: [projectTaskFixture(), projectTaskFixture({ task_id: 32, name: 'Design' })] })

  it.each<[string, (draft: ProjectDraft) => ProjectDraft]>([
    ['a name', (draft) => ({ ...draft, name: 'Other' })],
    ['a client', (draft) => ({ ...draft, client: { id: 13, name: 'Bluebird Coffee' } })],
    ['a day', (draft) => ({ ...draft, startsOn: '2027-01-04' })],
    ['a type', (draft) => chooseType(draft, 'fixed_fee')],
    ['a rate', (draft) => withNumber(draft, 'rate', 1)],
    ['a task that is off', (draft) => changeTask(draft, 32, { isOn: false })],
    ['a budget', (draft) => chooseBudget(draft, 'hours')],
  ])('sees %s, and that it was undone', (_, change) => {
    expect(hasChanges(start, change(start), {})).toBe(true)
    expect(hasChanges(start, { ...change(start), ...start }, {})).toBe(false)
  })

  it('sees text that is no number, and no spaces around a name', () => {
    expect(hasChanges(start, start, { rate: 'Type an amount, such as 1,200.' })).toBe(true)
    expect(hasChanges(start, { ...start, name: ' Website refresh ' }, {})).toBe(false)
  })
})

describe('pricesDiffer', () => {
  const tasks = [projectTaskFixture({ rate_cents: 12000 }), projectTaskFixture({ task_id: 32, name: 'Design', billable: false, rate_cents: 0 })]
  const start = opened({ tasks }, TEAM)
  const byTask = opened({ tasks, bill_by: 'task' }, TEAM)
  const byPerson = opened({ tasks, bill_by: 'person' }, TEAM)

  it.each<[string, ProjectDraft, ProjectDraft]>([
    ['another type', start, chooseType(start, 'fixed_fee')],
    ['another source of the rate', start, chooseBillBy(start, 'task')],
    ['another rate', start, withNumber(start, 'rate', 10500)],
    ['no rate', start, withNumber(start, 'rate', null)],
    ['a billable switch', start, changeTask(start, 32, { billable: true })],
    ['the rate of a task', byTask, withNumber(byTask, 'task.31.rate', 1)],
    ['the rate of a person', byPerson, withNumber(byPerson, 'person.8.rate', 1)],
  ])('sees %s', (_, before, after) => {
    expect(pricesDiffer(before, after)).toBe(true)
    expect(pricesDiffer(before, before)).toBe(false)
  })

  it.each<[string, ProjectDraft, ProjectDraft]>([
    ['another name', start, { ...start, name: 'Other' }],
    ['a budget', start, chooseBudget(start, 'hours')],
    ['the rate of a task while the project has one', start, withNumber(start, 'task.31.rate', 1)],
    ['the rate of a task that nobody pays for', byTask, withNumber(byTask, 'task.32.rate', 1)],
    ['a task that is taken off', byTask, changeTask(byTask, 31, { isOn: false })],
    ['a new task', start, addTask(start, ADVICE)],
    ['the own rate of a person, typed', byPerson, withNumber(byPerson, 'person.8.rate', 8000)],
  ])('does not see %s', (_, before, after) => {
    expect(pricesDiffer(before, after)).toBe(false)
  })

  it('does not look at the switches of a project that nobody pays for', () => {
    const free = opened({ type: 'non_billable', bill_by: 'none' })
    expect(pricesDiffer(free, changeTask(free, 31, { billable: false }))).toBe(false)
  })
})

describe('ratesOf and canCount', () => {
  it('has only what decides the worth of an hour', () => {
    const draft = withNumber(chooseBillBy(opened({}, TEAM), 'person'), 'person.8.rate', 8800)
    expect(ratesOf(draft)).toEqual({
      type: 'time_materials',
      bill_by: 'person',
      rate_cents: 9500,
      tasks: [
        { task_id: 31, billable: true, rate_cents: 12000 },
        { task_id: 32, billable: true, rate_cents: 0 },
      ],
      members: [{ user_id: 8, rate_cents: 8800 }],
    })
  })

  it('counts only with good rates and a task', () => {
    const draft = opened()
    expect(canCount(draft, {})).toBe(true)
    expect(canCount(draft, { rate: 'Type an amount, such as 1,200.' })).toBe(false)
    expect(canCount(withNumber(draft, 'rate', -1), {})).toBe(false)
    expect(canCount({ ...draft, name: '', budgetKind: 'hours' }, { hours: 'Type a time such as 30, 1:30 or 90m.' })).toBe(true)
    expect(canCount({ ...draft, tasks: draft.tasks.map((task) => ({ ...task, isOn: false })) }, {})).toBe(false)
  })
})

describe('rateBefore', () => {
  it('has the saved rate of a field that changed', () => {
    const start = opened({ bill_by: 'task' }, TEAM)
    expect(rateBefore(start, withNumber(start, 'task.31.rate', 1), 'task.31.rate')).toBe(12000)
    expect(rateBefore(start, start, 'task.31.rate')).toBeNull()
    // Nobody paid the rate of the whole project before.
    expect(rateBefore(start, withNumber(chooseBillBy(start, 'project'), 'rate', 1), 'rate')).toBeNull()
    expect(rateBefore(ready(), withNumber(ready(), 'rate', 1), 'rate')).toBeNull()
  })

  it('knows the own rate of a person', () => {
    const start = opened({ bill_by: 'person' }, TEAM)
    const draft = withNumber(start, 'person.8.rate', 8800)
    expect(rateBefore(start, draft, 'person.8.rate')).toBe(8000)
    expect(hourlyRateAt(start, 'person.8.rate')).toBe(8000)
    expect(hourlyRateAt(draft, 'person.8.rate')).toBe(8800)
  })
})

describe('keepProblems', () => {
  const draft: ProjectDraft = { ...chooseBudget(ready(TEAM), 'hours'), covers: 'task' }

  it.each<[keyof Problems, (draft: ProjectDraft) => ProjectDraft]>([
    ['name', (now) => ({ ...now, name: 'Other' })],
    ['name', (now) => ({ ...now, client: { id: 13, name: 'Bluebird Coffee' } })],
    ['client', (now) => ({ ...now, client: { id: 13, name: 'Bluebird Coffee' } })],
    ['ends', (now) => ({ ...now, startsOn: '2027-01-04' })],
    ['covers', (now) => withNumber(now, 'task.31.seconds', 0)],
    ['tasks', (now) => changeTask(now, 31, { isOn: false })],
    ['task.31.seconds', (now) => withNumber(now, 'task.31.seconds', 60)],
    ['task.31.seconds', (now) => changeTask(now, 31, { isOn: false })],
    ['budget', (now) => chooseBudget(now, 'none')],
  ])('drops what was said about %s when that changes', (key, change) => {
    expect(keepProblems({ [key]: 'Wrong.' }, draft, change(draft))).toEqual({})
    expect(keepProblems({ [key]: 'Wrong.' }, draft, { ...draft, code: 'A' })).toEqual({ [key]: 'Wrong.' })
  })
})

describe('refusalOf', () => {
  const draft: ProjectDraft = { ...chooseBudget(chooseBillBy(changeTask(ready(TEAM), 31, { isOn: false }), 'task'), 'hours'), covers: 'person' }
  const typed = withNumber(withNumber(draft, 'person.8.seconds', 3600), 'person.9.seconds', 60)

  it('puts each message at its field, by the rows that were sent', () => {
    const error = new ApiError(400, 'No.', { client_id: 'Archived.', name: 'Taken.', 'tasks.0.rate_cents': 'Too high.', 'members.1.budget_seconds': 'Too large.' })
    expect(refusalOf(error, typed, inputOf(typed))).toEqual({ problems: { client: 'Archived.', name: 'Taken.', 'task.32.rate': 'Too high.', 'person.9.seconds': 'Too large.' }, message: '' })
  })

  it('shows the rest above the buttons, also what is about a field that is not on screen', () => {
    const error = new ApiError(400, 'No.', { fee_cents: 'Bad fee.', 'tasks.0.budget_cents': 'Bad amount.', surprise: 'What is this?', 'tasks.0.task_id': 'Archived task.' })
    expect(refusalOf(error, typed, inputOf(typed))).toEqual({ problems: { tasks: 'Archived task.' }, message: 'Bad fee. Bad amount. What is this?' })
  })

  it('says whose timer it is', () => {
    const timers = [{ user: { id: 8, name: 'Sam O&#39;Brien' } }, { user: { id: 9, name: 'Priya Shah' } }]
    const error = new ApiError(409, 'A timer is running on Design. Stop it first.', {}, { code: 'timer_running', details: { timers } })
    expect(refusalOf(error, typed, inputOf(typed)).message).toBe("A timer is running on Design. Stop it first. Sam O'Brien and Priya Shah started it.")
  })

  it('has something to say about anything else', () => {
    expect(refusalOf(new ApiError(409, 'This project has invoices.', {}, { code: 'has_invoices' }), typed, inputOf(typed))).toEqual({ problems: {}, message: 'This project has invoices.' })
    expect(refusalOf(new Error('x'), typed, inputOf(typed)).message).not.toBe('')
  })
})
