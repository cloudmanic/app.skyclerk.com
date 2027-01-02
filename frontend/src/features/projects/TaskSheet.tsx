//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useContext, useState } from 'react'
import { Folder } from 'lucide-react'
import { useRefresh } from '../../api/core'
import { addTaskToProjects, updateTask, useKeepTask, type TaskFields } from '../../api/tasks'
import type { Task } from '../../api/types'
import { mayLeaveForm, useLeaveGuard } from '../../app/useLeaveGuard'
import { Pill } from '../../design/buttons'
import { Toggle } from '../../design/choices'
import { TextField } from '../../design/fields'
import { FormSection } from '../../design/groups'
import { MoneyField, writeCents } from '../../design/numbers'
import { useOverlay } from '../../design/overlays'
import { NavRow } from '../../design/rows'
import { Screen, Sheet } from '../../design/screen'
import { FormError } from '../../design/states'
import { MoneyFormatContext } from '../../lib/money'
import { plural } from '../../lib/text'
import { addQuestion, draftOf, fieldsOf, isSameTask, missingLine, NAME_TAKEN, projectCount, useTaskForm } from './tasks'

interface TaskSheetProps {
  /** The task as it is now. Its figures follow the server while the sheet is open, and the form does not. */
  task: Task
  /** Every task of the business, archived ones too. */
  tasks: Task[]
  /** Runs each time the task is stored, also while the sheet stays open. */
  onStored: (task: Task) => void
  /** Offers to bring an archived task back, and says whether it is back. */
  onOfferRestore: (task: Task) => Promise<boolean>
  onClose: () => void
}

/**
 * The sheet that changes a task, and that puts it on the projects that do not have it.
 */
export function TaskSheet({ task, tasks, onStored, onOfferRestore, onClose }: TaskSheetProps) {
  const overlay = useOverlay()
  const keep = useKeepTask()
  const refresh = useRefresh()
  const format = useContext(MoneyFormatContext)
  const [saved, setSaved] = useState<TaskFields>(() => fieldsOf(draftOf(task)))
  const { ref, draft, change, problems, refuse, setUnreadable, isUnreadable, busy, check, send } = useTaskForm({
    start: draftOf(task),
    others: tasks.filter((other) => other.id !== task.id),
    onArchivedName: async (archived) => {
      if (await onOfferRestore(archived)) refuse({ name: NAME_TAKEN })
    },
  })
  useLeaveGuard(isUnreadable || !isSameTask(saved, fieldsOf(draft)))

  /** Stores the task. A new name shows on every project. */
  async function store(fields: TaskFields) {
    const stored = await keep(updateTask(task.id, fields))
    setSaved(fieldsOf(draftOf(stored)))
    onStored(stored)
    if (stored.name !== task.name) void refresh('projects')
  }

  /** Saves the form and closes the sheet. After a refusal it stays open with everything that was typed. */
  async function save() {
    if (busy) return
    const fields = await check()
    if (!fields) return
    const isStored = await send(async () => {
      await store(fields)
      return true
    })
    if (!isStored) {
      // A refusal can come from a list that is out of date, as when somebody else has just used the name.
      void refresh('tasks')
      return
    }
    overlay.toast('Saved.')
    onClose()
  }

  /** Puts the task on every project that does not have it, after asking. They get what is on screen, so that is saved first. */
  async function addToProjects() {
    if (busy) return
    const fields = await check()
    if (!fields) return
    const sure = await overlay.confirm({ ...addQuestion(fields.name, task.missing_project_count), confirm: 'Add' })
    if (!sure) return
    /** Does both steps. */
    async function run(next: TaskFields) {
      // Somebody else can have changed the task since the sheet was opened, and the projects get what is stored.
      if (!isSameTask(fieldsOf(draftOf(task)), next)) await store(next)
      const result = await addTaskToProjects(task.id)
      await Promise.all([refresh('tasks'), refresh('projects')])
      return result
    }
    const result = await send(() => overlay.busy('Adding…', run(fields)))
    if (result) {
      overlay.toast(`Added to ${plural(result.added + result.restored, 'project')}.`)
      return
    }
    // The task can be on the projects all the same when only the reply was lost.
    void refresh('tasks')
    void refresh('projects')
  }

  /** Closes the sheet, and asks first when something is not saved. A save that is on its way is waited for. */
  async function close() {
    if (!busy && (await mayLeaveForm())) onClose()
  }

  return (
    <Sheet label={`Edit ${task.name}`} onClose={() => void close()}>
      <form
        ref={ref}
        noValidate
        className="flex max-h-[inherit] min-h-0 flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <Screen
          title={task.name}
          trailing={projectCount(task)}
          bottom={
            <div className="flex w-full flex-col gap-2.5">
              <FormError>{problems.form}</FormError>
              <Pill type="submit" variant="main" size="big" busy={busy}>
                Save
              </Pill>
            </div>
          }
        >
          <FormSection title="Task" hint={`${draft.billable ? 'The rate is a start for projects that bill by task. ' : ''}Projects that have this task keep what they have.`}>
            <TextField label="Name" autoComplete="off" value={draft.name} problem={problems.name} onChange={(name) => change({ name })} />
            <div>
              <Toggle label="Billable" detail="Time on it costs the client money." checked={draft.billable} onChange={(billable) => change({ billable })} />
              {/* The field stays on the page while it is closed, so that the rate is there again when the switch is. */}
              <div hidden={!draft.billable} className="border-t border-rule">
                <MoneyField label="Rate" suffix="an hour" placeholder={writeCents(0, format)} value={draft.rateCents} problem={problems.rate} onProblem={setUnreadable} onChange={(rateCents) => change({ rateCents })} />
              </div>
            </div>
          </FormSection>
          <FormSection title="Projects">
            <Toggle label="Add to new projects" detail="Every new project starts with this task." checked={draft.isDefault} onChange={(isDefault) => change({ isDefault })} />
            {task.active_project_count + task.missing_project_count > 0 && (
              <NavRow title="Add to all active projects now" subtitle={missingLine(task)} icon={<Folder size={20} strokeWidth={2.3} aria-hidden="true" />} disabled={task.missing_project_count === 0} onClick={() => void addToProjects()} />
            )}
          </FormSection>
        </Screen>
      </form>
    </Sheet>
  )
}
