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
import { useOverlay } from '../../design/overlays'
import { FormError } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { MoneyFormatContext } from '../../lib/money'
import { isSameTask, newDraft, useTaskForm } from './tasks'

interface TaskRowProps {
  /** Names the new task for the server, so that trying again after a lost reply makes no second one. */
  clientUuid: string
  /** Whether new projects start with the task. The list that the row is in decides it. */
  isDefault: boolean
  /** What is in the name when the row opens. */
  startName?: string
  /** Set to false for a row that opens while the person is busy somewhere else. It then leaves the keyboard there. */
  takesFocus?: boolean
  /** Every task of the business, archived ones too. */
  tasks: Task[]
  /**
   * Runs once the task is stored. `rest` is what was typed after the name while the save ran, and `isHere` says if the
   * keyboard is still in this row.
   */
  onAdded: (task: Task, rest: string, isHere: boolean) => void
  /** Offers to bring an archived task back, and says whether it is back. */
  onOfferRestore: (task: Task) => Promise<boolean>
  onClose: () => void
}

/**
 * The row in a list of tasks that takes a new one. Enter adds the task from any field, and Escape closes the row.
 */
export function TaskRow({ clientUuid, isDefault, startName, takesFocus = true, tasks, onAdded, onOfferRestore, onClose }: TaskRowProps) {
  const overlay = useOverlay()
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

  // The cursor goes behind what is in the name already, so that typing goes on where it was. The cursor alone would
  // bring only the first line of the row into view on a phone.
  useEffect(() => {
    if (!takesFocus) return
    ref.current?.scrollIntoView({ block: 'nearest' })
    const name = ref.current?.querySelector('input')
    name?.focus()
    name?.setSelectionRange(name.value.length, name.value.length)
  }, [ref, takesFocus])

  /** Adds the task. After a refusal the row stays as it is. */
  async function add() {
    if (busy) return
    const fields = await check()
    if (!fields) return
    const saved = await send(async () => {
      try {
        const made = await keep(createTask(fields, clientUuid))
        // A second try gets the task as it was sent the first time, which can be before a correction.
        return isSameTask(made, fields) ? made : await keep(updateTask(made.id, fields))
      } catch (error) {
        // A row that was opened in the other list took the place of this one, and with it the place for the words.
        if (!ref.current) void overlay.message({ title: `${fields.name} was not added`, message: errorMessage(error) })
        throw error
      }
    })
    if (!saved) {
      // A refusal can come from a list that is out of date, as when somebody else has just used the name.
      void refresh('tasks')
      return
    }
    // The next name can be on its way already while the save runs, and so can something else on the page.
    const typed = ref.current?.querySelector('input')?.value ?? ''
    const active = document.activeElement
    onAdded(saved, typed.startsWith(draft.name) ? typed.slice(draft.name.length) : '', active === document.body || Boolean(ref.current?.contains(active)))
  }

  /** Closes the row with Escape, unless a task is on its way, which cannot be taken back. The Escape that ends the typing of a Japanese word, say, is not meant for the row. */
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
      {/* One line on a wide window. On a phone the switch stands beside the name, which leaves the rate room for its digits. */}
      <div className="lg:flex lg:items-start lg:gap-x-5">
        <div className="flex items-start gap-x-5 lg:contents">
          <TextField
            bare
            label="Task name"
            autoComplete="off"
            value={draft.name}
            problem={problems.name}
            onChange={(name) => change({ name })}
            // The line around the field lies outside it, so that the name stands under the other names.
            className="-mx-2.5 flex-1 px-2.5 outline-pen focus-within:outline-2"
          />
          <div className="flex h-[52px] items-center gap-2.5">
            <label htmlFor={switchId} className="t-meta cursor-pointer text-ink2">
              Billable
            </label>
            <Toggle bare id={switchId} label="Billable" checked={draft.billable} onChange={(billable) => change({ billable })} />
          </div>
        </div>
        <div className="flex items-start gap-x-3 lg:contents">
          {/* The room stays when the rate goes, so that the buttons do not move under the pointer. */}
          <div className="min-h-[52px] min-w-0 flex-1 pt-1 lg:w-[130px] lg:flex-none">
            <div hidden={!draft.billable}>
              <MoneyField bare label="Rate an hour" placeholder={writeCents(0, format)} value={draft.rateCents} problem={problems.rate} onProblem={setUnreadable} onChange={(rateCents) => change({ rateCents })} />
            </div>
          </div>
          <div className="flex h-[52px] items-center gap-x-3 lg:gap-x-5">
            <Pill type="submit" variant="main" size="small" busy={busy}>
              Add
            </Pill>
            <Pill size="small" onClick={onClose} disabled={busy}>
              Cancel
            </Pill>
          </div>
        </div>
      </div>
      <FormError className="pb-[9px]">{problems.form}</FormError>
    </form>
  )
}
