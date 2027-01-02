//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useContext } from 'react'
import { Toggle } from '../../design/choices'
import { DurationField } from '../../design/duration'
import { CheckboxRow } from '../../design/fields'
import { AddRow, SectionLabel } from '../../design/groups'
import { MoneyField, writeCents } from '../../design/numbers'
import { DataTable, type Column } from '../../design/table'
import { cx } from '../../lib/cx'
import { formatDuration } from '../../lib/duration'
import { MoneyFormatContext, useCents } from '../../lib/money'
import { NO_RATE } from './BillingFields'
import { asksBillable, asksBudgetFor, asksRateFor, BUDGET_TOO_LARGE, budgetTotal, changeTask, MAX_BUDGET_SECONDS, rateBefore, UNREADABLE_HOURS, type TaskRow } from './projectDraft'
import type { ProjectForm } from './useProjectForm'

interface ProjectTasksTableProps {
  form: ProjectForm
  /** Picks a task that is not in the list, or makes one. */
  onAdd: () => void
}

/**
 * The tasks of a project, with a tick for each one it uses. The columns for a rate and for hours are there only while
 * each task has its own.
 */
export function ProjectTasksTable({ form, onAdd }: ProjectTasksTableProps) {
  const format = useContext(MoneyFormatContext)
  const cents = useCents()
  const { draft, change, number, problemAt, isLocked } = form
  const hasRates = asksRateFor(draft, 'task')
  const budget = asksBudgetFor(draft, 'task')
  const total = budgetTotal(draft, 'task')
  const problem = problemAt('tasks')
  // On a phone the switch and one field leave too little room for the name of a task.
  const stacks = [asksBillable(draft), hasRates, budget !== null].filter(Boolean).length > 1

  const columns: Column<TaskRow>[] = [
    {
      id: 'task',
      title: 'Task',
      cell: (task) => (
        <CheckboxRow
          label={
            <>
              <span className={cx('t-name break-words', task.isOn ? 'text-ink' : 'text-ink2')}>{task.name}</span>
              {/* The space keeps the two words apart when they are read out. */}
              {task.isArchived && ' '}
              {task.isArchived && <span className="t-meta ml-1 text-ink2">Archived</span>}
            </>
          }
          checked={task.isOn}
          onChange={(isOn) => change((now) => changeTask(now, task.id, { isOn }))}
          disabled={isLocked || (!task.canBeOn && !task.isOn)}
        />
      ),
    },
  ]
  if (asksBillable(draft)) {
    columns.push({
      id: 'billable',
      title: 'Billable',
      align: 'right',
      width: '84px',
      cell: (task) => task.isOn && <Toggle bare label={`${task.name} is billable`} checked={task.billable} onChange={(billable) => change((now) => changeTask(now, task.id, { billable }))} disabled={isLocked} />,
    })
  }
  if (hasRates) {
    columns.push({
      id: 'rate',
      title: 'Rate an hour',
      align: 'right',
      width: '128px',
      stacks,
      cell: (task) => {
        if (!task.isOn) return null
        if (!task.billable) return <NoNumber />
        const before = rateBefore(form.start, draft, `task.${task.id}.rate`)
        return <MoneyField bare label={`Rate an hour for ${task.name}`} placeholder={writeCents(0, format)} allowsNegative hint={before === null ? undefined : `Was ${cents(before)}`} {...number(`task.${task.id}.rate`)} />
      },
    })
  }
  if (budget) {
    columns.push({
      id: 'budget',
      title: budget === 'seconds' ? 'Hours' : 'Amount',
      align: 'right',
      width: budget === 'seconds' ? '104px' : '128px',
      stacks,
      cell: (task) => {
        if (!task.isOn) return null
        if (budget === 'seconds') {
          return <DurationField bare="table" label={`Hours for ${task.name}`} format={form.timeFormat} placeholder="none" max={MAX_BUDGET_SECONDS} tooMuch={BUDGET_TOO_LARGE} unreadable={UNREADABLE_HOURS} {...number(`task.${task.id}.seconds`)} />
        }
        return task.billable ? <MoneyField bare label={`Amount for ${task.name}`} placeholder="none" {...number(`task.${task.id}.cents`)} /> : <NoNumber />
      },
      total: <span className="t-money">{budget === 'seconds' ? formatDuration(total, form.timeFormat) : cents(total)}</span>,
    })
  }

  const isWithoutRate = hasRates && draft.tasks.some((task) => task.isOn && task.billable && number(`task.${task.id}.rate`).value === null)
  return (
    <section className="w-full">
      <SectionLabel trailing={!isLocked && <span className="t-meta text-right text-ink2">Untick what this project does not need</span>}>Tasks</SectionLabel>
      {problem && (
        // There is no one field to send the keyboard to, so the message takes it.
        <p role="alert" tabIndex={-1} className="t-meta pt-1 text-out">
          {problem}
        </p>
      )}
      <DataTable
        label="Tasks"
        columns={columns}
        rows={draft.tasks}
        rowKey={(task) => task.id}
        sticky={false}
        totalTitle={budget ? 'Total budget' : undefined}
        lastRow={!isLocked && <AddRow title="Add a task" onClick={onAdd} testId="project-add-task" />}
      />
      {isWithoutRate && <p className="t-small mt-3 max-w-prose text-ink2">{NO_RATE}</p>}
    </section>
  )
}

/** Stands where a task has nothing to fill in, because nobody pays for it. */
function NoNumber() {
  return (
    <span className="t-body flex min-h-11 w-full items-center justify-end text-ink2">
      <span aria-hidden="true">–</span>
      <span className="sr-only">Not billable</span>
    </span>
  )
}
