//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useEffect, useId, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { contactName, createContact, useContact } from '../../api/contacts'
import { useRefresh } from '../../api/core'
import { useMembers, type Member } from '../../api/members'
import { createProject, repriceProject, restoreProject, updateProject, useProject, type ProjectInput, type RepriceResult } from '../../api/projects'
import { createTask, useKeepTask, useTasks } from '../../api/tasks'
import { useTimeFormat } from '../../api/time'
import type { Contact, Project, Task } from '../../api/types'
import { useLeaveGuard } from '../../app/useLeaveGuard'
import { Pill, PillLink } from '../../design/buttons'
import { DateField, NoteField, PickerRow, TextField } from '../../design/fields'
import { Columns, Disclosure, FormSection, Slip } from '../../design/groups'
import { useOverlay } from '../../design/overlays'
import { Screen, Sheet } from '../../design/screen'
import { EmptyState, ErrorState, FormError, LoadingState } from '../../design/states'
import { ApiError, errorMessage } from '../../lib/api'
import { formatDateBrief, formatDaySpan, parseDay, startOfMonth, toDayString } from '../../lib/dates'
import type { DurationFormat } from '../../lib/duration'
import { plural } from '../../lib/text'
import { ClientPicker } from '../clients/ClientPicker'
import { ManagersOnly } from '../more/parts'
import { BillingFields } from './BillingFields'
import { BudgetFields } from './BudgetFields'
import { addTask, changeTask, draftOf, inputOf, newProject, pricesDiffer, refusalOf, type ClientChoice, type FieldKey, type Problems, type ProjectDraft } from './projectDraft'
import { ProjectPeopleTable } from './ProjectPeopleTable'
import { ProjectTasksTable } from './ProjectTasksTable'
import { RepriceFields, type RepriceChoice } from './RepriceFields'
import { useProjectForm } from './useProjectForm'

/** The list of projects, which is where the form goes to. */
const LIST = '/projects'

const LOADING = 'Loading the project…'
const NOT_LOADED = 'We could not load the project. Please try again.'

/** The fields that stand under "More details". */
const DETAILS: FieldKey[] = ['code', 'starts', 'ends', 'notes']

/** What stands in an address where the id of a project or a client belongs, or null when it is no id. */
function readId(text: string | null | undefined): number | null {
  return text && /^\d+$/.test(text) && Number(text) > 0 ? Number(text) : null
}

/**
 * Sets up a new project, or changes the one the address names. It is for the owner and admins.
 */
export function ProjectEditorScreen() {
  const { id } = useParams()
  return (
    <ManagersOnly title={id === undefined ? 'New project' : 'Edit project'} back={LIST} width="wide" loadingText={LOADING} errorText={NOT_LOADED}>
      {id === undefined ? <NewProject /> : <SavedProject key={id} id={readId(id)} />}
    </ManagersOnly>
  )
}

/**
 * Says once that everything a form starts with is there and fresh. From then on it stays true, because a form that is
 * open must not start again when something loads again.
 */
function useReady(isFresh: boolean): boolean {
  const [isReady, setIsReady] = useState(false)
  if (isFresh && !isReady) setIsReady(true)
  return isReady || isFresh
}

/**
 * Loads what a new project starts with. The client in the address is a help and not a condition, so one that is
 * archived or unknown is left out.
 */
function NewProject() {
  const [params] = useSearchParams()
  const clientId = readId(params.get('client'))
  const tasks = useTasks('active')
  const members = useMembers('active')
  const client = useContact(clientId)
  const hours = useTimeFormat()
  const isReady = useReady(!hours.isPending && tasks.isSuccess && !tasks.isFetching && members.isSuccess && !members.isFetching && !client.isFetching)

  if (!isReady || !tasks.data || !members.data) return <Waiting title="New project" queries={[tasks, members]} />
  const choice = client.data && !client.data.archived_at ? { id: client.data.id, name: contactName(client.data) } : null
  return <ProjectEditor members={members.data} tasks={tasks.data} timeFormat={hours.format} client={choice} />
}

/**
 * Loads a saved project with what its form needs beside it. The form keeps the project as it was opened: when another
 * person changes it, what is typed here must stay, and the server says at the save what does not go together.
 */
function SavedProject({ id }: { id: number | null }) {
  const tasks = useTasks('active')
  const members = useMembers('active')
  const project = useProject(id)
  const hours = useTimeFormat()
  const [opened, setOpened] = useState<Project | null>(null)
  const isReady = !hours.isPending && tasks.isSuccess && !tasks.isFetching && members.isSuccess && !members.isFetching && project.isSuccess && !project.isFetching
  if (isReady && !opened) setOpened(project.data)

  // A project that was brought back can be changed, so its form starts again.
  if (opened && tasks.data && members.data) return <ProjectEditor key={opened.archived_at ? 'archived' : 'active'} project={opened} members={members.data} tasks={tasks.data} timeFormat={hours.format} onRestore={setOpened} />
  if (id === null || (project.error instanceof ApiError && project.error.status === 404)) {
    return (
      <Screen title="Edit project" back={LIST} width="wide">
        <EmptyState title="We could not find that project." message="It may have been deleted.">
          <PillLink to={LIST}>See your projects</PillLink>
        </EmptyState>
      </Screen>
    )
  }
  return <Waiting title="Edit project" queries={[project, tasks, members]} />
}

interface WaitingProps {
  title: string
  queries: Array<{ isError: boolean; error: unknown; refetch: () => unknown }>
}

/**
 * What stands in place of the form until everything it starts with is there. Nothing is drawn before, so nothing jumps.
 */
function Waiting({ title, queries }: WaitingProps) {
  const failed = queries.filter((query) => query.isError)
  return (
    <Screen title={title} back={LIST} width="wide">
      {failed.length > 0 ? <ErrorState message={errorMessage(failed[0].error, NOT_LOADED)} onRetry={() => failed.forEach((query) => void query.refetch())} /> : <LoadingState text={LOADING} />}
    </Screen>
  )
}

interface ProjectEditorProps {
  /** The stored project, or nothing for a new one. */
  project?: Project
  /** The people and the tasks that the business uses now. */
  members: Member[]
  tasks: Task[]
  timeFormat: DurationFormat
  /** Who a new project is for, when that is known. */
  client?: ClientChoice | null
  /** Takes an archived project that was brought back. */
  onRestore?: (restored: Project) => void
}

/**
 * The form. All rules about what belongs together are in the draft; this draws them, loads what is picked, and saves.
 */
function ProjectEditor({ project, members, tasks, timeFormat, client, onRestore }: ProjectEditorProps) {
  const overlay = useOverlay()
  const navigate = useNavigate()
  const location = useLocation()
  const refresh = useRefresh()
  const keepTask = useKeepTask()
  const id = useId()
  const element = useRef<HTMLFormElement>(null)
  const form = useProjectForm(() => (project ? draftOf(project, members, tasks) : newProject(members, tasks, client)), Boolean(project?.archived_at), timeFormat)
  const { start, draft, change, problemAt, isLocked } = form

  const [isPickingClient, setIsPickingClient] = useState(false)
  const [showsDetails, setShowsDetails] = useState(false)
  const [reprice, setReprice] = useState<RepriceChoice>(() => ({ isOn: false, from: toDayString(startOfMonth()) }))
  const [message, setMessage] = useState('')
  const [refusals, setRefusals] = useState(0)
  const isSaving = useRef(false)

  // Every try to add the project has the same id, so that a try after a lost reply does not make a second one.
  const [clientUuid] = useState(() => crypto.randomUUID())
  const hasLostReply = useRef(false)
  const taskUuids = useRef(new Map<string, string>())

  const withoutAsking = useLeaveGuard(form.isChanged)
  const hasInvoices = project !== undefined && (project.usage.invoices > 0 || project.usage.invoiced_entries > 0)
  const canReprice = project !== undefined && !isLocked && project.usage.time_entries > 0 && pricesDiffer(start, draft)

  // A new project needs a client and then a name, so the keyboard goes there. It waits until the picker is gone,
  // because that gives the keyboard back to the row it came from.
  const next = useRef<'client' | 'name' | null>(project ? null : start.client ? 'name' : 'client')
  useEffect(() => {
    if (isPickingClient || !next.current) return
    document.getElementById(id + next.current)?.focus()
    next.current = null
  }, [id, isPickingClient])

  // What is wrong can be far from the button, so the keyboard goes to the first of it.
  useEffect(() => {
    if (refusals === 0) return
    const first = element.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid], [role="alert"]')
    // A message about a choice stands beside its answers, and one of those has to take the keyboard.
    const answer = first?.getAttribute('role') === 'alert' ? first.closest('fieldset')?.querySelector<HTMLElement>('input:checked, input:enabled') : null
    const target = answer ?? first
    target?.focus()
    target?.scrollIntoView({ block: 'center' })
  }, [refusals])

  /** Shows why nothing was saved. */
  function refuse(problems: Problems, text: string = '') {
    setMessage(text)
    if (DETAILS.some((key) => problems[key])) setShowsDetails(true)
    setRefusals((count) => count + 1)
  }

  /** Takes the client that was picked, and moves on to the name when that is still to be typed. */
  function takeClient(contact: Contact) {
    change((now) => ({ ...now, client: { id: contact.id, name: contactName(contact) } }))
    if (!draft.name) next.current = 'name'
    setIsPickingClient(false)
  }

  /** Adds a client by name. What goes wrong is shown by the picker. */
  async function addClient(name: string) {
    // The screen is covered meanwhile, so that no other client is picked that this one would then replace.
    const added = await overlay.busy('Adding…', createContact({ name, is_client: true }))
    void refresh('contacts')
    overlay.toast(`${contactName(added)} has been added.`)
    takeClient(added)
  }

  /** Offers the tasks that are not in the list, and makes a new one from a name that is typed. */
  async function pickTask() {
    const listed = new Set(draft.tasks.map((task) => task.id))
    const offered = new Map(tasks.filter((task) => !listed.has(task.id)).map((task) => [task.id, task]))
    const picked = await overlay.pickOne<number>({
      title: 'Add a task',
      options: [...offered.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })).map((task) => ({ value: task.id, label: task.name })),
      selected: null,
      addNoun: 'task',
      onAdd: async (typed) => {
        const name = typed.trim().replace(/\s+/g, ' ')
        // The name can be one of the unticked tasks in the list. That one is meant then.
        const known = draft.tasks.find((task) => task.canBeOn && task.name.toLowerCase() === name.toLowerCase())
        if (known) return { value: known.id, label: known.name }
        const uuid = taskUuids.current.get(name) ?? crypto.randomUUID()
        taskUuids.current.set(name, uuid)
        const added = await keepTask(createTask({ name, billable_by_default: true, default_rate_cents: 0, is_default: false }, uuid))
        offered.set(added.id, added)
        return { value: added.id, label: added.name }
      },
    })
    if (picked === undefined) return
    const task = offered.get(picked)
    change((now) => (task ? addTask(now, task) : changeTask(now, picked, { isOn: true })))
  }

  /** Adds the project. When the reply to an earlier try was lost, the server can answer with that one, so what is on screen now is saved over it. */
  async function add(input: ProjectInput): Promise<Project> {
    try {
      const saved = await createProject(input, clientUuid)
      return hasLostReply.current ? await updateProject(saved.id, input) : saved
    } catch (error) {
      if (!(error instanceof ApiError) || error.status === 0 || error.status >= 500) hasLostReply.current = true
      throw error
    }
  }

  /** Gives older time the new rate. The project is saved by then, so only this part is tried again. Returns null when it stays as it is. */
  async function changeOlderTime(projectId: number): Promise<RepriceResult | null> {
    for (;;) {
      try {
        return await overlay.busy('Changing older time…', repriceProject(projectId, { from: reprice.from, preview: false }))
      } catch {
        const isRetry = await overlay.confirm({ title: 'The project is saved', message: 'Its older time still has the old rate. Try that part again?', confirm: 'Try again', cancel: 'Not now' })
        if (!isRetry) return null
      }
    }
  }

  /** Sends the project, and then changes its older time when that was asked for. Says whether the project was saved. */
  async function send(ready: ProjectDraft): Promise<boolean> {
    const input = inputOf(ready)
    let saved: Project
    try {
      saved = await overlay.busy('Saving…', project ? updateProject(project.id, input) : add(input))
    } catch (error) {
      const refusal = refusalOf(error, ready, input)
      form.refuse(refusal.problems)
      refuse(refusal.problems, refusal.message)
      return false
    }
    const changed = canReprice && reprice.isOn ? await changeOlderTime(saved.id) : null
    void refresh('projects')
    void refresh('contacts')
    if (changed) void refresh('time')
    overlay.toast(changed && changed.entries > 0 ? `Saved. ${plural(changed.entries, 'entry has', 'entries have')} the new rate.` : project ? 'Saved.' : `${saved.name} has been added.`)
    withoutAsking(() => void navigate(LIST, { replace: true }))
    return true
  }

  /** Checks the form and saves it once. After a save the form is on its way out, so a second press does nothing then either. */
  async function save() {
    if (isSaving.current || isLocked) return
    const { ready, problems } = form.check()
    if (!ready) return refuse(problems)
    isSaving.current = true
    setMessage('')
    let isSaved = false
    try {
      isSaved = await send(ready)
    } finally {
      isSaving.current = isSaved
    }
  }

  /** Brings an archived project back. The form starts again with it. */
  async function restore(archived: Project) {
    setMessage('')
    let restored: Project
    try {
      restored = await overlay.busy('Restoring…', restoreProject(archived.id))
    } catch (error) {
      return setMessage(errorMessage(error))
    }
    overlay.toast(`${restored.name} is back.`)
    void refresh('projects')
    void refresh('contacts')
    onRestore?.(restored)
  }

  // Without a page before this one, such as in a new tab, Back has nowhere to go.
  const back = project || location.key === 'default' ? LIST : true

  return (
    <>
      <form
        ref={element}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <Screen
          title={project ? project.name : 'New project'}
          headline={project ? undefined : 'What are you working on?'}
          trailing={project ? 'Edit project' : 'New project'}
          width="wide"
          back={back}
          bottomFills
          bottom={
            !isLocked && (
              <div className="flex w-full flex-col gap-2.5">
                <FormError>{message}</FormError>
                <div className="flex w-full gap-2.5">
                  <div className="min-w-0 flex-1">
                    <Pill type="submit" variant="main" size="big" data-testid="project-save">
                      Save project
                    </Pill>
                  </div>
                  <Pill size="big" fills={false} onClick={() => void (back === true ? navigate(-1) : navigate(back))} className="shrink-0">
                    Cancel
                  </Pill>
                </div>
              </div>
            )
          }
        >
          {project && isLocked && (
            <Slip className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
              <p className="t-body">Archived. Restore it to make changes.</p>
              <Pill onClick={() => void restore(project)} data-testid="project-restore">
                Restore
              </Pill>
              <FormError className="basis-full">{message}</FormError>
            </Slip>
          )}
          <Columns className="max-lg:!grid-cols-1">
            <div className="flex min-w-0 flex-col gap-[26px]">
              <FormSection title="The work">
                <PickerRow
                  id={`${id}client`}
                  label="Client"
                  value={draft.client?.name}
                  placeholder="Who is it for?"
                  onClick={() => setIsPickingClient(true)}
                  hint={hasInvoices ? 'This project has invoices, so its client stays.' : undefined}
                  problem={problemAt('client')}
                  disabled={isLocked || hasInvoices}
                />
                <TextField id={`${id}name`} label="Project" autoComplete="off" placeholder="Website refresh" value={draft.name} onChange={(name) => change((now) => ({ ...now, name }))} problem={problemAt('name')} disabled={isLocked} />
                <Disclosure title="More details" detail={showsDetails ? undefined : detailsText(draft)} open={showsDetails} onToggle={() => setShowsDetails((was) => !was)}>
                  <TextField label="Code" autoComplete="off" placeholder="WEB-01" value={draft.code} onChange={(code) => change((now) => ({ ...now, code }))} problem={problemAt('code')} disabled={isLocked} />
                  <DateField label="Starts" value={draft.startsOn} onChange={(startsOn) => change((now) => ({ ...now, startsOn }))} placeholder="Not set" canBeBlank problem={problemAt('starts')} disabled={isLocked} />
                  <DateField
                    label="Ends"
                    value={draft.endsOn}
                    onChange={(endsOn) => change((now) => ({ ...now, endsOn }))}
                    placeholder="Not set"
                    canBeBlank
                    hint="For your own planning. You can track time outside them."
                    problem={problemAt('ends')}
                    disabled={isLocked}
                  />
                  <NoteField label="Notes" value={draft.notes} onChange={(notes) => change((now) => ({ ...now, notes }))} placeholder="Anything worth remembering" problem={problemAt('notes')} disabled={isLocked} />
                </Disclosure>
              </FormSection>
              <BillingFields form={form} hasInvoices={hasInvoices}>
                {canReprice && <RepriceFields form={form} projectId={project.id} choice={reprice} onChange={setReprice} className={draft.type === 'time_materials' ? undefined : 'mt-3'} />}
              </BillingFields>
            </div>
            <div className="flex min-w-0 flex-col gap-[26px]">
              <BudgetFields form={form} />
              <ProjectTasksTable form={form} onAdd={() => void pickTask()} />
              <ProjectPeopleTable form={form} />
            </div>
          </Columns>
        </Screen>
      </form>
      {/* The picker has a form of its own for its search, which must not send this one. */}
      {isPickingClient && (
        <Sheet label="Client" onClose={() => setIsPickingClient(false)}>
          <ClientPicker selectedId={draft.client?.id ?? null} others onPick={takeClient} onAddNew={addClient} />
        </Sheet>
      )}
    </>
  )
}

/**
 * Says what is under "More details" while it is closed: what is filled in, or else what could be.
 */
function detailsText({ code, startsOn, endsOn, notes }: ProjectDraft): string {
  const [from, to] = [parseDay(startsOn), parseDay(endsOn)]
  const days = from && to ? formatDaySpan(from, to) : from ? `From ${formatDateBrief(from)}` : to && `Until ${formatDateBrief(to)}`
  return [code.trim(), days, notes.trim() && 'Notes'].filter(Boolean).join(' · ') || 'Code, dates, notes'
}
