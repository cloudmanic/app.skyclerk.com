//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useEffect, useRef, useState } from 'react'
import { Archive, ListChecks, Pencil, Trash2 } from 'lucide-react'
import { flushSync } from 'react-dom'
import { useRefresh } from '../../api/core'
import { archiveTask, deleteTask, restoreTask, useDropTask, useKeepTask, useTasks } from '../../api/tasks'
import type { Task } from '../../api/types'
import { Pill } from '../../design/buttons'
import { AddRow, Disclosure, RuledStack } from '../../design/groups'
import { PenWord } from '../../design/marks'
import { Menu, type MenuItem } from '../../design/menu'
import { useOverlay } from '../../design/overlays'
import { ListRow } from '../../design/rows'
import { Screen } from '../../design/screen'
import { EmptyState, ErrorState, LoadingState } from '../../design/states'
import { DataTable, type Column } from '../../design/table'
import { errorMessage } from '../../lib/api'
import { useCents } from '../../lib/money'
import { plural } from '../../lib/text'
import { useMedia, WIDE } from '../../lib/useMedia'
import { ManagersOnly } from '../more/parts'
import { TaskRow } from './TaskRow'
import { TaskSheet } from './TaskSheet'
import { groupOf, groupTasks, timeEntriesOf, timerMessage, type OpenGroup, type TaskGroup } from './tasks'

const TITLE = 'Tasks'
const LOADING = 'Loading your tasks…'
const FAILED = 'We could not load your tasks. Please try again.'

const ICON = { size: 17, strokeWidth: 2.4 } as const

/** The two lists that tasks can be added to, in the order of the screen. */
const LISTS: Array<{ group: OpenGroup; title: string }> = [
  { group: 'default', title: 'Added to new projects' },
  { group: 'other', title: 'Other tasks' },
]

/**
 * The list of tasks that every project draws from, for the owner and admins.
 */
export function TasksScreen() {
  return (
    <ManagersOnly title={TITLE} back="/more" loadingText={LOADING} errorText={FAILED}>
      <TaskLists />
    </ManagersOnly>
  )
}

/** The row that takes a new task. Its id goes with the task, and another id is another row. */
interface NewRow {
  group: OpenGroup
  uuid: string
  startName: string
  takesFocus: boolean
}

/** Where the keyboard goes once a task has left the list it was in. */
interface Handoff {
  /** The task as it was before the change. */
  task: Task
  /** The task whose menu gets the keyboard. Without one it goes to "Add a task". */
  nextId: number | undefined
}

/**
 * Gives the keyboard to the menu of a task, or else to what adds a task to a list.
 */
function focusTask(page: HTMLElement | null, id: number | undefined, group: TaskGroup) {
  const menu = id === undefined ? null : page?.querySelector<HTMLElement>(`[data-task="${id}"] [aria-haspopup="menu"]`)
  const add = page?.querySelector(`[data-add="${group}"]`) ?? page?.querySelector('[data-add]')
  const target = menu ?? add?.querySelector<HTMLElement>('input, button')
  target?.focus()
}

/**
 * The two lists with their rows, the archived tasks, and everything that can be done with them.
 */
function TaskLists() {
  const overlay = useOverlay()
  const keep = useKeepTask()
  const drop = useDropTask()
  const refresh = useRefresh()
  const query = useTasks('all')
  const page = useRef<HTMLDivElement>(null)
  const [row, setRow] = useState<NewRow | null>(null)
  const [editing, setEditing] = useState<Task | null>(null)
  const [showsArchived, setShowsArchived] = useState(false)
  const [news, setNews] = useState('')
  const handoff = useRef<Handoff | null>(null)
  const isWide = useMedia(WIDE)
  const columns = useTaskColumns(isWide, actions)

  const tasks = query.data
  const groups = tasks && groupTasks(tasks)
  const activeCount = groups ? groups.default.length + groups.other.length : 0

  // The button that had the keyboard goes away with its row. An open sheet keeps the keyboard until it is closed.
  useEffect(() => {
    const goal = handoff.current
    if (!goal || !tasks || editing) return
    const now = tasks.find((task) => task.id === goal.task.id)
    if (now && groupOf(now) === groupOf(goal.task)) return
    handoff.current = null
    focusTask(page.current, goal.nextId, groupOf(goal.task))
  }, [tasks, editing])

  /** Notes which row gets the keyboard when a task leaves its list: the next one, or "Add a task" after the last. */
  function passOn(task: Task) {
    const group = groupOf(task)
    const list = groups?.[group] ?? []
    const at = list.findIndex((other) => other.id === task.id)
    // "Add a task" is far from the archived tasks, so there the row before the last one is nearer.
    handoff.current = { task, nextId: (list[at + 1] ?? (group === 'archived' ? list[at - 1] : undefined))?.id }
  }

  /** Opens an empty row at the end of a list. Another open row closes. */
  function openRow(group: OpenGroup) {
    setRow({ group, uuid: crypto.randomUUID(), startName: '', takesFocus: true })
  }

  /** Closes the new row and gives the keyboard back to the button that opened it. */
  function closeRow(group: OpenGroup) {
    flushSync(() => setRow(null))
    focusTask(page.current, undefined, group)
  }

  /** Runs work on a task under a cover. Says whether it was done; `explain` gets what went wrong. */
  async function run(text: string, work: Promise<unknown>, explain: (error: unknown) => Promise<void>): Promise<boolean> {
    try {
      await overlay.busy(text, work)
    } catch (error) {
      const goal = handoff.current
      handoff.current = null
      // Most refusals come from a list that is out of date.
      void refresh('tasks')
      await explain(error)
      // The new list can be without the row that had the keyboard, as when only the reply was lost.
      requestAnimationFrame(() => {
        if (goal && document.activeElement === document.body) focusTask(page.current, goal.nextId, groupOf(goal.task))
      })
      return false
    }
    void refresh('projects')
    return true
  }

  /** Says that something did not work. */
  async function oops(error: unknown) {
    await overlay.message({ title: 'Oops!', message: errorMessage(error) })
  }

  /** Archives a task and says so, or says whose timer is in the way. */
  async function sendArchive(task: Task) {
    passOn(task)
    const isDone = await run('Archiving…', keep(archiveTask(task.id)), async (error) => {
      const timer = timerMessage(error, task.name)
      await (timer ? overlay.message(timer) : oops(error))
    })
    if (isDone) overlay.toast(`${task.name} has been archived.`)
  }

  /** Archives a task after asking. */
  async function archive(task: Task) {
    const sure = await overlay.confirm({ title: `Archive ${task.name}?`, message: 'Nobody can track time on it any more. Hours already tracked stay.', confirm: 'Archive' })
    if (sure) await sendArchive(task)
  }

  /** Brings a task back and says whether it is back. */
  async function sendRestore(task: Task): Promise<boolean> {
    const isDone = await run('Restoring…', keep(restoreTask(task.id)), oops)
    if (isDone) overlay.toast(`${task.name} is back.`)
    return isDone
  }

  /** Brings back a task from the archived ones. Nothing is lost by it, so it does not ask. */
  async function restore(task: Task) {
    passOn(task)
    await sendRestore(task)
  }

  /** Offers to bring a task back in place of giving its name to another one. The keyboard stays in the form that asked. */
  async function offerRestore(task: Task): Promise<boolean> {
    const sure = await overlay.confirm({ title: `You had a task called ${task.name}`, message: 'It is archived. Bring it back with its history?', confirm: 'Restore it' })
    return sure && sendRestore(task)
  }

  /** Says why a task with time cannot be deleted, and offers to archive it. */
  async function explainStay(task: Task, count: number) {
    const title = `${task.name} stays`
    const time = count > 0 ? `It has ${plural(count, 'time entry', 'time entries')}` : 'It has time entries'
    if (task.archived_at) return overlay.message({ title, message: `${time}, so it can only be archived.` })
    if (await overlay.confirm({ title, message: `${time}. You can archive it instead.`, confirm: 'Archive' })) await sendArchive(task)
  }

  /** Deletes a task after asking. One with time is explained without asking. */
  async function remove(task: Task) {
    if (task.time_entry_count > 0) return explainStay(task, task.time_entry_count)
    const sure = await overlay.confirm({ title: `Delete ${task.name}?`, message: 'It will be gone for good.', confirm: 'Delete', danger: true })
    if (!sure) return
    passOn(task)
    const isDone = await run('Deleting…', drop(task.id, deleteTask(task.id)), async (error) => {
      const count = timeEntriesOf(error)
      await (count === null ? oops(error) : explainStay(task, count))
    })
    if (isDone) overlay.toast(`${task.name} has been deleted.`)
  }

  /** Lists what can be done with a task. An archived one has a button to restore it beside its menu. */
  function actions(task: Task): MenuItem[] {
    const destroy: MenuItem = { id: 'delete', label: 'Delete', icon: <Trash2 {...ICON} />, danger: true, onSelect: () => void remove(task) }
    if (task.archived_at) return [destroy]
    return [
      { id: 'edit', label: 'Edit', icon: <Pencil {...ICON} />, onSelect: () => setEditing(task) },
      { id: 'archive', label: 'Archive', icon: <Archive {...ICON} />, onSelect: () => void archive(task) },
      destroy,
    ]
  }

  return (
    <Screen
      title={TITLE}
      headline="What do you do all day?"
      back="/more"
      trailing={activeCount > 0 ? plural(activeCount, 'task') : undefined}
      hero={<p className="t-body mt-2 text-ink2">Every hour you track goes on a task. Projects start with the first list.</p>}
    >
      {!tasks || !groups ? (
        query.isError ? (
          <ErrorState message={FAILED} onRetry={() => void query.refetch()} />
        ) : (
          <LoadingState text={LOADING} />
        )
      ) : (
        <div ref={page} className="flex flex-col gap-[26px]">
          {activeCount === 0 && !row ? (
            <EmptyState icon={<ListChecks size={22} strokeWidth={2.4} aria-hidden="true" />} title="No tasks yet" message="Add what you do for clients, such as Design or Meetings.">
              <span data-add="default">
                <Pill onClick={() => openRow('default')}>Add a task</Pill>
              </span>
            </EmptyState>
          ) : (
            LISTS.map(({ group, title }) => (
              <section key={group} className="w-full">
                <header className="flex min-h-10 items-end gap-2">
                  <h2 className="t-card-title text-ink">{title}</h2>
                  <span className="t-label text-ink2">{groups[group].length}</span>
                </header>
                <DataTable
                  label={title}
                  columns={columns}
                  rows={groups[group]}
                  rowKey={(task) => task.id}
                  // A name of its own hides what is drawn in the cell, and on a narrow window that is the billing too.
                  rowLabel={(task) => (isWide ? `Edit ${task.name}` : `Edit ${task.name}, ${billingWord(task).toLowerCase()}`)}
                  onRowPress={setEditing}
                  lastRow={
                    <div data-add={group}>
                      {row?.group === group ? (
                        <TaskRow
                          key={row.uuid}
                          clientUuid={row.uuid}
                          isDefault={group === 'default'}
                          startName={row.startName}
                          takesFocus={row.takesFocus}
                          tasks={tasks}
                          onAdded={(task, rest, isHere) => {
                            setNews(`${task.name} has been added.`)
                            // The row can have been closed, or opened in the other list, while the task was saved.
                            setRow((now) => (now?.uuid === row.uuid ? { group, uuid: crypto.randomUUID(), startName: rest, takesFocus: isHere } : now))
                          }}
                          onOfferRestore={offerRestore}
                          onClose={() => closeRow(group)}
                        />
                      ) : (
                        <AddRow title="Add a task" onClick={() => openRow(group)} testId={`task-add-${group}`} />
                      )}
                    </div>
                  }
                />
              </section>
            ))
          )}
          {groups.archived.length > 0 && (
            <RuledStack>
              <Disclosure title={plural(groups.archived.length, 'archived task')} open={showsArchived} onToggle={() => setShowsArchived((shown) => !shown)}>
                {groups.archived.map((task) => (
                  <ListRow
                    key={task.id}
                    title={<span className="text-ink2">{task.name}</span>}
                    trailing={
                      <span className="flex shrink-0 items-center gap-2.5" data-task={task.id}>
                        <Pill size="small" onClick={() => void restore(task)} aria-label={`Restore ${task.name}`}>
                          Restore
                        </Pill>
                        <Menu label={`More for ${task.name}`} items={actions(task)} />
                      </span>
                    }
                  />
                ))}
              </Disclosure>
            </RuledStack>
          )}
        </div>
      )}
      <p aria-live="polite" className="sr-only">
        {news}
      </p>
      {editing && tasks && (
        <TaskSheet
          task={tasks.find((task) => task.id === editing.id) ?? editing}
          tasks={tasks}
          onStored={(stored) => {
            handoff.current = groupOf(stored) === groupOf(editing) ? null : { task: editing, nextId: stored.id }
          }}
          onOfferRestore={offerRestore}
          onClose={() => setEditing(null)}
        />
      )}
    </Screen>
  )
}

/**
 * The word for how the time on a task is billed.
 */
function billingWord(task: Task): string {
  return task.billable_by_default ? 'Billable' : 'Non-billable'
}

/**
 * How the time on a task is billed. Work that brings in money stands out.
 */
function Billing({ task }: { task: Task }) {
  return task.billable_by_default ? <PenWord tone="green">{billingWord(task)}</PenWord> : <span className="t-meta text-ink2">{billingWord(task)}</span>
}

/**
 * The columns of both lists. On a narrow window the billing stands under the name, where there is room for it. The
 * widths are fixed, so that the two lists line up whatever is in them.
 */
function useTaskColumns(isWide: boolean, actions: (task: Task) => MenuItem[]): Column<Task>[] {
  const cents = useCents()
  return [
    {
      id: 'task',
      title: 'Task',
      cell: (task) =>
        isWide ? (
          task.name
        ) : (
          <>
            <span className="t-name line-clamp-2 break-words text-ink">{task.name}</span>
            <span className="mt-1 block">
              <Billing task={task} />
            </span>
          </>
        ),
    },
    { id: 'billing', title: 'Billing', width: isWide ? '23%' : undefined, hidesWhenNarrow: true, cell: (task) => <Billing task={task} /> },
    {
      id: 'rate',
      title: 'Rate an hour',
      align: 'right',
      width: isWide ? '21%' : '106px',
      cell: (task) => (!task.billable_by_default ? null : task.default_rate_cents ? cents(task.default_rate_cents) : <span className="t-label text-ink2">No rate</span>),
    },
    {
      id: 'menu',
      title: 'More',
      hidesTitle: true,
      align: 'right',
      width: isWide ? '70px' : '54px',
      cell: (task) => (
        <span data-task={task.id}>
          <Menu label={`More for ${task.name}`} items={actions(task)} />
        </span>
      ),
    },
  ]
}
