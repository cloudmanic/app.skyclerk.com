//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useContext, useEffect, useId, type KeyboardEvent } from 'react'
import { useRefresh } from '../../api/core'
import { createTask, updateTask, useKeepTask } from '../../api/tasks'
import type { Task } from '../../api/types'
import { Pill } from '../../design/buttons'
import { Toggle } from '../../design/choices'
import { TextField } from '../../design/fields'
import { MoneyField, writeCents } from '../../design/numbers'
import { FormError } from '../../design/states'
import { MoneyFormatContext } from '../../lib/money'
import { isSameTask, newDraft, useTaskForm } from './tasks'

interface TaskRowProps {
  /** Names the new task for the server, so that trying again after a lost reply makes no second one. */
  clientUuid: string
  /** Whether new projects start with the task. The list that the row is in decides it. */
  isDefault: boolean
  /** What is in the name when the row opens. */
  startName?: string
  /** Every task of the business, archived ones too. */
  tasks: Task[]
  /** Runs once the task is stored. `rest` is what was typed after the name while the save ran. */
  onAdded: (task: Task, rest: string) => void
  /** Offers to bring an archived task back, and says whether it is back. */
  onOfferRestore: (task: Task) => Promise<boolean>
  onClose: () => void
}

/**
 * The row in a list of tasks that takes a new one. Enter adds the task from any field, and Escape closes the row.
 */
export function TaskRow({ clientUuid, isDefault, startName, tasks, onAdded, onOfferRestore, onClose }: TaskRowProps) {
  const keep = useKeepTask()
  const refresh = useRefresh()
  const format = useContext(MoneyFormatContext)
  const switchId = useId()
  const { ref, draft, change, problems, setUnreadable, busy, check, send } = useTaskForm({
    start: newDraft(isDefault, startName),
    // The task of this row can be stored already when the reply was lost, and its name is then no problem.
    others: tasks.filter((task) => task.client_uuid !== clientUuid),
    onArchivedName: async (task) => {
      if (await onOfferRestore(task)) onClose()
    },
  })

  // The cursor goes behind what is in the name already, so that typing goes on where it was.
  useEffect(() => {
    const name = ref.current?.querySelector('input')
    name?.focus()
    name?.setSelectionRange(name.value.length, name.value.length)
  }, [ref])

  /** Adds the task. After a refusal the row stays as it is. */
  async function add() {
    if (busy) return
    const fields = await check()
    if (!fields) return
    const saved = await send(async () => {
      const made = await keep(createTask(fields, clientUuid))
      // A second try gets the task as it was sent the first time, which can be before a correction.
      return isSameTask(made, fields) ? made : keep(updateTask(made.id, fields))
    })
    if (!saved) {
      // A refusal can come from a list that is out of date, as when somebody else has just used the name.
      void refresh('tasks')
      return
    }
    // The next name can be on its way already while the save runs.
    const typed = ref.current?.querySelector('input')?.value ?? ''
    onAdded(saved, typed.startsWith(draft.name) ? typed.slice(draft.name.length) : '')
  }

  /** Closes the row with Escape. The Escape that ends the typing of a Japanese word, say, is not meant for the row. */
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing && !busy) onClose()
  }

  return (
    <form
      ref={ref}
      noValidate
      aria-label="New task"
      className="py-[5px]"
      onKeyDown={onKeyDown}
      onSubmit={(event) => {
        event.preventDefault()
        void add()
      }}
    >
      <div className="flex flex-wrap items-start gap-x-2 lg:flex-nowrap lg:gap-x-5">
        <TextField
          bare
          label="Task name"
          autoComplete="off"
          value={draft.name}
          problem={problems.name}
          onChange={(name) => change({ name })}
          // The line around the field lies outside it, so that the name stands under the other names.
          className="-mx-2.5 basis-full px-2.5 outline-pen focus-within:outline-2 max-lg:basis-[calc(100%+20px)] lg:flex-1 lg:basis-0"
        />
        <div className="flex h-[52px] items-center gap-2 lg:gap-2.5">
          <label htmlFor={switchId} className="t-meta cursor-pointer text-ink2">
            Billable
          </label>
          <Toggle bare id={switchId} label="Billable" checked={draft.billable} onChange={(billable) => change({ billable })} />
        </div>
        {/* The room stays when the rate goes, so that the buttons do not move under the pointer. */}
        <div className="min-h-[52px] min-w-[78px] flex-1 pt-1 lg:w-[130px] lg:flex-none">
          <div hidden={!draft.billable}>
            <MoneyField bare label="Rate an hour" placeholder={writeCents(0, format)} value={draft.rateCents} problem={problems.rate} onProblem={setUnreadable} onChange={(rateCents) => change({ rateCents })} />
          </div>
        </div>
        <div className="flex h-[52px] items-center gap-2 lg:gap-5">
          <Pill type="submit" variant="main" size="small" busy={busy} className="max-lg:!px-3">
            Add
          </Pill>
          <Pill size="small" onClick={() => !busy && onClose()} className="max-lg:!px-3">
            Cancel
          </Pill>
        </div>
      </div>
      <FormError className="pb-[9px]">{problems.form}</FormError>
    </form>
  )
}
