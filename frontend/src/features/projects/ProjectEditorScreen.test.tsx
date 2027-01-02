//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { accountKey } from '../../api/core'
import type { Member } from '../../api/members'
import type { ProjectInput } from '../../api/projects'
import { projectFixture, projectTaskFixture, taskFixture, timeSettingsFixture } from '../../api/testing'
import type { Contact, Project } from '../../api/types'
import { renderScreen } from '../../test/render'
import { fail, failFields, json, mockServer, page, type Handler, type Reply } from '../../test/server'
import { ACME, CLIENT, LOST } from '../clients/testData'
import { at, makeContact, ME_MEMBER, meRoute, SAM_OWNS } from '../more/testData'
import { SOLO, TASK_LIST, TEAM } from './formTesting'
import { ProjectEditorScreen } from './ProjectEditorScreen'
import { addsTasks, CREATE as CREATE_TASK, TASKS } from './testData'

const MEMBERS = `GET ${at('/members')}`
const CONTACTS = `GET ${at('/contacts')}`
const SETTINGS = `GET ${at('/time-settings')}`
const ADD_CONTACT = `POST ${at('/contacts')}`
const CREATE = `POST ${at('/projects')}`
const ONE = `GET ${at('/projects/41')}`
const UPDATE = `PUT ${at('/projects/41')}`
const RESTORE = `POST ${at('/projects/41/restore')}`
const REPRICE = `POST ${at('/projects/41/reprice')}`

/** A contact that is not a client yet. */
const PAT = makeContact({ id: 14, name: '', first_name: 'Pat', last_name: 'Blum', is_client: false })

/** A project with time on it, which can get another rate. */
const USED: Partial<Project> = { usage: { time_entries: 14, invoiced_entries: 0, invoices: 0 } }

/** Exactly what the server gets for a client and a name, when nothing else is touched. */
const PLAIN: ProjectInput = {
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
}

/** Answers a saved project as the server does: with what was sent. */
const keeps: Handler = ({ body }) => json(projectFixture({ name: (body as ProjectInput).name }))

/** Answers a while after it was asked, as a real server does. */
const slowly = (reply: Reply): Handler => () => new Promise((resolve) => setTimeout(() => resolve(reply), 60))

/** Finds contacts by name, and knows who is a client. */
function searching(contacts: Contact[]): Handler {
  return ({ query }) => page(contacts.filter((contact) => (query.kind === 'all' || contact.is_client) && `${contact.name} ${contact.first_name} ${contact.last_name}`.toLowerCase().includes((query.search ?? '').toLowerCase())), { limit: 50 })
}

/** The endpoints that every form asks. */
function base(members: Member[]): Record<string, Handler> {
  return { ...meRoute(), [MEMBERS]: json(members), [TASKS]: json(TASK_LIST), [SETTINGS]: json(timeSettingsFixture()), [CLIENT]: json(ACME), [CONTACTS]: searching([ACME, PAT]) }
}

/** Opens the form for a new project. */
async function openNew(routes: Record<string, Handler> = {}, { members = SOLO, query = '?client=12' } = {}) {
  const server = mockServer({ ...base(members), [CREATE]: keeps, ...routes })
  const view = renderScreen(<ProjectEditorScreen />, { route: `/projects/new${query}` })
  await screen.findByLabelText('Project')
  return { server, ...view }
}

/** Opens the form for the saved project. */
async function openSaved(project: Partial<Project> = {}, routes: Record<string, Handler> = {}, members = SOLO) {
  const server = mockServer({ ...base(members), [ONE]: json(projectFixture(project)), [UPDATE]: keeps, ...routes })
  const view = renderScreen(<ProjectEditorScreen />, { route: '/projects/41/edit', path: '/projects/:id/edit' })
  await screen.findByLabelText('Project')
  return { server, ...view }
}

/** Presses Save. */
const save = (user: UserEvent) => user.click(screen.getByTestId('project-save'))

/** Types over what a field has. */
async function retype(user: UserEvent, label: string, text: string) {
  await user.clear(screen.getByLabelText(label))
  await user.type(screen.getByLabelText(label), text)
}

describe('a new project', () => {
  it('needs a client and a name, and says nothing about people to somebody who works alone', async () => {
    const { server, user, location, container } = await openNew({}, { query: '' })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('What are you working on?')
    expect(container).not.toHaveTextContent(/person|people/i)
    expect(screen.getByRole('button', { name: /^Client/ })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: /^Client/ }))
    await user.click(await screen.findByRole('radio', { name: /Acme Studio/ }))
    await waitFor(() => expect(screen.getByLabelText('Project')).toHaveFocus())
    await user.keyboard('Website refresh{Enter}')
    await waitFor(() => expect(location()).toBe('/projects'))
    expect(screen.getByText('Website refresh has been added.')).toBeInTheDocument()
    expect(server.calls(CREATE).map((call) => call.body)).toEqual([{ ...PLAIN, client_uuid: expect.stringMatching(/^[0-9a-f-]{36}$/) }])
    expect(screen.queryByText('Leave without saving?')).toBeNull()
  })

  it('starts with the client of the address, and leaves an archived or unknown one out', async () => {
    const first = await openNew()
    expect(screen.getByRole('button', { name: /^Client/ })).toHaveTextContent('Acme Studio')
    expect(screen.getByLabelText('Project')).toHaveFocus()
    first.unmount()
    const second = await openNew({ [CLIENT]: json({ ...ACME, archived_at: '2026-12-03T12:00:00Z' }) })
    expect(screen.getByRole('button', { name: /^Client/ })).toHaveTextContent('Who is it for?')
    second.unmount()
    await openNew({ [CLIENT]: fail('Contact not found.', 400) })
    expect(screen.getByRole('button', { name: /^Client/ })).toHaveTextContent('Who is it for?')
  })

  it('makes another contact a client by choosing it', async () => {
    const { server, user } = await openNew({}, { query: '' })
    await user.click(screen.getByRole('button', { name: /^Client/ }))
    await user.type(screen.getByRole('searchbox'), 'Pat')
    await user.click(await screen.findByRole('radio', { name: /Pat Blum/ }))
    await user.type(screen.getByLabelText('Project'), 'Logo')
    await save(user)
    await waitFor(() => expect(server.calls(CREATE)).toHaveLength(1))
    expect(server.calls(CREATE)[0].body).toMatchObject({ client_id: 14, name: 'Logo' })
  })

  it('adds a client without leaving the form, and keeps what was typed', async () => {
    const { server, user } = await openNew({ [ADD_CONTACT]: ({ body }) => ({ status: 201, body: makeContact({ id: 60, ...(body as Partial<Contact>) }) }) }, { query: '' })
    await user.type(screen.getByLabelText('Project'), 'Menu')
    await user.click(screen.getByRole('button', { name: /^Client/ }))
    await user.type(screen.getByRole('searchbox'), 'Bluebird Coffee')
    await user.click(await screen.findByTestId('client-add-new'))
    expect(await screen.findByText('Bluebird Coffee has been added.')).toBeInTheDocument()
    expect(server.calls(ADD_CONTACT).map((call) => call.body)).toEqual([expect.objectContaining({ name: 'Bluebird Coffee', is_client: true })])
    expect(screen.getByLabelText('Project')).toHaveValue('Menu')
    await save(user)
    await waitFor(() => expect(server.calls(CREATE)).toHaveLength(1))
    expect(server.calls(CREATE)[0].body).toMatchObject({ client_id: 60, name: 'Menu' })
  })

  it('shows in the picker why a client was not added', async () => {
    const { user } = await openNew({ [ADD_CONTACT]: failFields({ name: 'A contact with this name exists.' }) }, { query: '' })
    await user.click(screen.getByRole('button', { name: /^Client/ }))
    await user.type(screen.getByRole('searchbox'), 'Acme')
    await user.type(screen.getByRole('searchbox'), ' Two')
    await user.click(await screen.findByTestId('client-add-new'))
    expect(await within(screen.getByRole('dialog')).findByText('A contact with this name exists.')).toBeInTheDocument()
  })

  it('makes a task, ticks it, and sends it', async () => {
    const { server, user } = await openNew({ [CREATE_TASK]: addsTasks() })
    await user.type(screen.getByLabelText('Project'), 'Logo')
    await user.click(screen.getByRole('button', { name: 'Add a task' }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getAllByRole('radio').map((option) => option.textContent)).toEqual(['Advice', 'Travel'])
    await user.type(dialog.getByRole('searchbox'), 'Photos')
    await user.click(await dialog.findByText(/Add .*Photos/))
    expect(await screen.findByRole('checkbox', { name: 'Photos' })).toBeChecked()
    expect(server.calls(CREATE_TASK).map((call) => call.body)).toEqual([{ name: 'Photos', billable_by_default: true, default_rate_cents: 0, is_default: false, client_uuid: expect.any(String) }])
    await save(user)
    await waitFor(() => expect(server.calls(CREATE)).toHaveLength(1))
    expect((server.calls(CREATE)[0].body as ProjectInput).tasks.map((task) => task.task_id)).toEqual([31, 32, 50])
  })

  it('sends the same id when a task is tried again', async () => {
    const { server, user } = await openNew({ [CREATE_TASK]: LOST })
    await user.click(screen.getByRole('button', { name: 'Add a task' }))
    const dialog = within(screen.getByRole('dialog'))
    await user.type(dialog.getByRole('searchbox'), 'Photos')
    await user.click(await dialog.findByText(/Add .*Photos/))
    await dialog.findByRole('alert')
    server.on({ [CREATE_TASK]: addsTasks() })
    await user.click(await dialog.findByText(/Add .*Photos/))
    expect(await screen.findByRole('checkbox', { name: 'Photos' })).toBeChecked()
    const ids = server.calls(CREATE_TASK).map((call) => (call.body as { client_uuid: string }).client_uuid)
    expect(ids).toHaveLength(2)
    expect(ids[0]).toBe(ids[1])
  })

  it('has the extra choices for a business with more people, and sends an own rate as nothing', async () => {
    const { server, user } = await openNew({}, { members: TEAM })
    await user.type(screen.getByLabelText('Project'), 'Logo')
    expect(screen.queryByRole('heading', { name: /^People/ })).toBeNull()
    await user.click(screen.getByRole('radio', { name: 'A rate per person' }))
    expect(screen.getByRole('heading', { name: /^People/ })).toBeInTheDocument()
    await user.type(screen.getByLabelText('Rate an hour for Sam Ortiz'), '75')
    await save(user)
    await waitFor(() => expect(server.calls(CREATE)).toHaveLength(1))
    expect(server.calls(CREATE)[0].body).toMatchObject({ bill_by: 'person', members: [{ user_id: 8, rate_cents: 7500, budget_seconds: null }] })
  })

  it('says what is missing and goes to the first of it', async () => {
    const { server, user } = await openNew({}, { query: '' })
    await save(user)
    expect(screen.getByText('Choose a client.')).toBeInTheDocument()
    expect(screen.getByText('Give the project a name.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Client/ })).toHaveFocus()
    expect(server.calls(CREATE)).toHaveLength(0)
  })

  it('goes to the message when no task is ticked', async () => {
    const { user } = await openNew()
    await user.type(screen.getByLabelText('Project'), 'Logo')
    for (const name of ['Consulting', 'design']) await user.click(screen.getByRole('checkbox', { name }))
    await save(user)
    expect(screen.getByText('Pick at least one task.').closest('[role="alert"]')).toHaveFocus()
  })

  it.each([['abc'], ['2000000']])('goes to a rate that is wrong, and not to the choice around it: %s', async (text) => {
    const { server, user } = await openNew()
    await user.type(screen.getByLabelText('Project'), 'Logo')
    await retype(user, 'Rate', text)
    await save(user)
    expect(screen.getByLabelText('Rate')).toBeInvalid()
    await waitFor(() => expect(screen.getByLabelText('Rate')).toHaveFocus())
    expect(server.calls(CREATE)).toHaveLength(0)
  })

  it('sends the same id again after a failure, and then the newest values', async () => {
    const { server, user, location } = await openNew({ [CREATE]: LOST, [UPDATE]: keeps })
    await user.type(screen.getByLabelText('Project'), 'Logo')
    await save(user)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Project'), ' two')
    // The first try did arrive, so the server answers with the project as it was then.
    server.on({ [CREATE]: json(projectFixture({ name: 'Logo' })) })
    await save(user)
    await waitFor(() => expect(location()).toBe('/projects'))
    const ids = server.calls(CREATE).map((call) => (call.body as { client_uuid: string }).client_uuid)
    expect(new Set(ids).size).toBe(1)
    expect(server.calls(UPDATE).map((call) => (call.body as ProjectInput).name)).toEqual(['Logo two'])
  })

  it('saves what is on screen after two lost replies, whichever try arrived', async () => {
    const { server, user, location } = await openNew({ [CREATE]: LOST, [UPDATE]: keeps })
    await user.type(screen.getByLabelText('Project'), 'Logo')
    await save(user)
    await screen.findByRole('alert')
    await user.type(screen.getByLabelText('Project'), ' two')
    await save(user)
    await waitFor(() => expect(server.calls(CREATE)).toHaveLength(2))
    await retype(user, 'Project', 'Logo')
    server.on({ [CREATE]: json(projectFixture({ name: 'Logo two' })) })
    await save(user)
    await waitFor(() => expect(location()).toBe('/projects'))
    expect(server.calls(UPDATE).map((call) => (call.body as ProjectInput).name)).toEqual(['Logo'])
    expect(screen.getByText('Logo has been added.')).toBeInTheDocument()
  })

  it('sends one request for a double press', async () => {
    const { server, user, location } = await openNew({ [CREATE]: slowly(json(projectFixture())) })
    await user.type(screen.getByLabelText('Project'), 'Logo')
    await user.keyboard('{Enter}{Enter}')
    await user.dblClick(screen.getByTestId('project-save'))
    await waitFor(() => expect(location()).toBe('/projects'))
    expect(server.calls(CREATE)).toHaveLength(1)
  })

  it('has the lists load again after a save, and is not in the way of Back', async () => {
    const { client, user, location, router } = await openNew()
    for (const part of ['projects', 'contacts', 'time']) client.setQueryData(accountKey(part, 'list'), [])
    await user.type(screen.getByLabelText('Project'), 'Logo')
    await save(user)
    await waitFor(() => expect(location()).toBe('/projects'))
    expect(router.state.historyAction).toBe('REPLACE')
    expect(['projects', 'contacts', 'time'].map((part) => client.getQueryState(accountKey(part, 'list'))?.isInvalidated)).toEqual([true, true, false])
  })

  it('goes back to where it was opened from', async () => {
    const server = mockServer(base(SOLO))
    const { user, router, location } = renderScreen(<ProjectEditorScreen />, { route: '/clients/12', path: '/projects/new' })
    await act(() => router.navigate('/projects/new?client=12'))
    await screen.findByLabelText('Project')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(location()).toBe('/clients/12'))
    expect(server.calls(CREATE)).toHaveLength(0)
  })

  it('asks before changes are lost, and not without any', async () => {
    const { user, router, location } = await openNew()
    await user.type(screen.getByLabelText('Project'), 'Logo')
    await act(() => router.navigate('/ledger'))
    expect(await screen.findByText('Leave without saving?')).toBeInTheDocument()
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(screen.getByLabelText('Project')).toHaveValue('Logo')
    await user.clear(screen.getByLabelText('Project'))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(location()).toBe('/projects'))
  })

  it('waits for the tasks and the people, and tries again', async () => {
    const server = mockServer({ ...base(SOLO), [TASKS]: fail('Busy.', 500) })
    const { user } = renderScreen(<ProjectEditorScreen />, { route: '/projects/new' })
    expect(screen.getByText('Loading the project…')).toBeInTheDocument()
    expect(await screen.findByText('Busy.')).toBeInTheDocument()
    server.on({ [TASKS]: json(TASK_LIST) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByLabelText('Project')).toBeInTheDocument()
    expect(server.calls(MEMBERS)).toHaveLength(1)
  })

  it('is closed to a member, and asks for nothing', async () => {
    const server = mockServer({ ...base(SAM_OWNS), ...meRoute(ME_MEMBER) })
    renderScreen(<ProjectEditorScreen />, { route: '/projects/new' })
    expect(await screen.findByText('For the owner and admins')).toBeInTheDocument()
    expect(server.calls(TASKS)).toHaveLength(0)
  })
})

describe('a saved project', () => {
  it('sends back what it was opened with, and only asks about changes', async () => {
    const { server, user, location } = await openSaved({ code: 'WEB-01', starts_on: '2027-01-04', ends_on: '2027-03-31' })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Website refresh')
    expect(screen.getByText('WEB-01 · Jan 4 – Mar 31')).toBeInTheDocument()
    expect(screen.getByTestId('back')).toHaveAttribute('href', '/projects')
    await save(user)
    await waitFor(() => expect(location()).toBe('/projects'))
    expect(screen.getByText('Saved.')).toBeInTheDocument()
    expect(server.calls(UPDATE).map((call) => call.body)).toEqual([{ ...PLAIN, code: 'WEB-01', starts_on: '2027-01-04', ends_on: '2027-03-31' }])
  })

  it.each<[string, Handler, string]>([
    ['with decimals', json(timeSettingsFixture({ time_format: 'decimal' })), '1.50'],
    ['with minutes', json(timeSettingsFixture({ time_format: 'hhmm' })), '1:30'],
    ['with minutes when the settings do not load', fail('Busy.', 500), '1:30'],
  ])('shows hours the way the business writes them, %s', async (_, settings, text) => {
    await openSaved({ budget_by: 'project_hours', budget_seconds: 5400 }, { [SETTINGS]: settings })
    expect(screen.getByLabelText('Hours')).toHaveValue(text)
  })

  it('opens More details for a problem in it', async () => {
    const { server, user } = await openSaved({ starts_on: '2027-03-31', ends_on: '2027-01-04' })
    expect(screen.queryByLabelText('Code')).toBeNull()
    await save(user)
    expect(screen.getByText('The end date is before the start date.')).toBeInTheDocument()
    expect(screen.getByLabelText('Code')).toBeInTheDocument()
    expect(server.calls(UPDATE)).toHaveLength(0)
  })

  it('draws the people of a project that is billed by person, also for somebody who works alone', async () => {
    await openSaved({ bill_by: 'person' })
    expect(screen.getByRole('radio', { name: 'A rate per person' })).toBeChecked()
    expect(screen.getByRole('heading', { name: /^People/ })).toBeInTheDocument()
  })

  it('keeps its client and its type once there is an invoice, and says why', async () => {
    const first = await openSaved({ usage: { time_entries: 3, invoiced_entries: 0, invoices: 1 } })
    expect(screen.getByRole('button', { name: /^Client/ })).toBeDisabled()
    expect(screen.getByText('This project has invoices, so its client stays.')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Not billed' })).toBeDisabled()
    expect(screen.getByText('This project has invoices, so it cannot change to Not billed.')).toBeInTheDocument()
    first.unmount()
    await openSaved({ usage: { time_entries: 3, invoiced_entries: 2, invoices: 0 } })
    expect(screen.getByRole('button', { name: /^Client/ })).toBeDisabled()
  })

  it('puts a message of the server at its field, and the rest above the buttons', async () => {
    const { server, user } = await openSaved({ bill_by: 'task' }, { [UPDATE]: failFields({ name: 'This client already has an active project with this name.', 'tasks.1.rate_cents': 'The rate must be between 0 and 1,000,000.00.' }) })
    await save(user)
    await waitFor(() => expect(screen.getByLabelText('Project')).toHaveFocus())
    expect(screen.getByLabelText('Project')).toHaveAccessibleDescription('This client already has an active project with this name.')
    expect(screen.getByLabelText('Rate an hour for Design')).toBeInvalid()
    expect(screen.getByLabelText('Rate an hour for Consulting')).toBeValid()
    server.on({ [UPDATE]: fail('The books are closed.', 409) })
    await save(user)
    expect(await screen.findByText('The books are closed.')).toBeInTheDocument()
  })

  it('starts with a fresh copy, because saving an old one would undo what others did', async () => {
    const server = mockServer({ ...base(SOLO), [ONE]: slowly(json(projectFixture({ name: 'Newer name' }))) })
    const { client, router } = renderScreen(<ProjectEditorScreen />, { route: '/clients/12', path: '/projects/:id/edit' })
    client.setQueryData(accountKey('projects', 'one', 41), projectFixture({ name: 'Older name' }))
    await act(() => router.navigate('/projects/41/edit'))
    expect(await screen.findByLabelText('Project')).toHaveValue('Newer name')
    expect(server.calls(ONE)).toHaveLength(1)
  })

  it('keeps what is typed when somebody else archives the project, and shows what the server says', async () => {
    const { server, user, client } = await openSaved()
    await retype(user, 'Project', 'My new name')
    server.on({ [ONE]: json(projectFixture({ archived_at: '2026-12-03T12:00:00Z' })), [UPDATE]: fail('This project is archived. Restore it first.', 409) })
    await act(() => client.invalidateQueries())
    expect(server.calls(ONE)).toHaveLength(2)
    expect(screen.getByLabelText('Project')).toHaveValue('My new name')
    await save(user)
    expect(await screen.findByText('This project is archived. Restore it first.')).toBeInTheDocument()
  })

  it('lets the client be changed back when an invoice was made in the meantime', async () => {
    const { server, user, client } = await openSaved()
    server.on({ [ONE]: json(projectFixture({ usage: { time_entries: 1, invoiced_entries: 1, invoices: 1 } })) })
    await act(() => client.invalidateQueries())
    expect(screen.getByRole('button', { name: /^Client/ })).toBeEnabled()
    server.on({ [UPDATE]: fail('This project has invoices, so its client stays.', 409) })
    await save(user)
    expect(await screen.findByText('This project has invoices, so its client stays.')).toBeInTheDocument()
  })

  it('says so when there is no such project', async () => {
    const server = mockServer({ ...base(SOLO), [ONE]: fail('Not found.', 404) })
    const first = renderScreen(<ProjectEditorScreen />, { route: '/projects/41/edit', path: '/projects/:id/edit' })
    expect(await screen.findByText('We could not find that project.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'See your projects' })).toHaveAttribute('href', '/projects')
    first.unmount()
    renderScreen(<ProjectEditorScreen />, { route: '/projects/abc/edit', path: '/projects/:id/edit' })
    expect(await screen.findByText('We could not find that project.')).toBeInTheDocument()
    expect(server.calls(ONE)).toHaveLength(1)
  })

  it('can only be looked at while it is archived, until it is restored', async () => {
    const { server, user } = await openSaved({ archived_at: '2026-12-03T12:00:00Z' })
    expect(screen.getByText('Archived. Restore it to make changes.')).toBeInTheDocument()
    expect(screen.queryByTestId('project-save')).toBeNull()
    expect(screen.getByLabelText('Project')).toBeDisabled()
    expect(screen.getByRole('button', { name: /^Client/ })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /More details/ }))
    expect(screen.getByLabelText('Code')).toBeDisabled()
    server.on({ [RESTORE]: json(projectFixture()) })
    await user.click(screen.getByTestId('project-restore'))
    expect(await screen.findByText('Website refresh is back.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('Project')).toBeEnabled())
    expect(screen.getByTestId('project-save')).toBeInTheDocument()
  })

  it('says why it could not be restored', async () => {
    const { user } = await openSaved({ archived_at: '2026-12-03T12:00:00Z' }, { [RESTORE]: fail('This client is archived. Restore it first.', 409) })
    await user.click(screen.getByTestId('project-restore'))
    expect(await screen.findByText('This client is archived. Restore it first.')).toBeInTheDocument()
  })
})

describe('the rate of a project with time', () => {
  const question = () => screen.queryByRole('switch', { name: 'Also change time you have not billed yet' })
  const COUNTED = json({ entries: 14, difference_cents: 42000, skipped: { invoiced: 0, locked: 0 } })

  it('offers to change older time for another rate, not for another name and not without time', async () => {
    const first = await openSaved(USED)
    await retype(first.user, 'Project', 'Other')
    expect(question()).toBeNull()
    await retype(first.user, 'Rate', '105')
    expect(question()).not.toBeChecked()
    first.unmount()
    const second = await openSaved()
    await retype(second.user, 'Rate', '105')
    expect(question()).toBeNull()
  })

  it('saves the project first and then only changes the time', async () => {
    const { server, user, location } = await openSaved(USED, { [REPRICE]: COUNTED })
    await retype(user, 'Rate', '105')
    await user.click(question() as HTMLElement)
    await user.click(screen.getByRole('button', { name: 'Clear From' }))
    expect(await screen.findByText('+$420.00')).toBeInTheDocument()
    await save(user)
    await waitFor(() => expect(location()).toBe('/projects'))
    expect(screen.getByText('Saved. 14 entries have the new rate.')).toBeInTheDocument()
    const changes = server.requests.filter((request) => request.method !== 'GET').map((request) => [request.method, request.path, request.body])
    expect(changes).toEqual([
      ['POST', at('/projects/41/reprice'), expect.objectContaining({ from: '', preview: true, rate_cents: 10500 })],
      ['PUT', at('/projects/41'), expect.objectContaining({ rate_cents: 10500 })],
      ['POST', at('/projects/41/reprice'), { from: '', preview: false }],
    ])
  })

  it('leaves older time alone when that was not asked for', async () => {
    const { server, user, location } = await openSaved(USED)
    await retype(user, 'Rate', '105')
    await save(user)
    await waitFor(() => expect(location()).toBe('/projects'))
    expect(server.calls(REPRICE)).toHaveLength(0)
  })

  it('changes no time when the project was not saved', async () => {
    const { server, user } = await openSaved(USED, { [REPRICE]: COUNTED, [UPDATE]: fail('Busy.', 500) })
    await retype(user, 'Rate', '105')
    await user.click(question() as HTMLElement)
    await screen.findByText('+$420.00')
    await save(user)
    expect(await screen.findByText('Busy.')).toBeInTheDocument()
    expect(server.calls(REPRICE).every((call) => (call.body as { preview: boolean }).preview)).toBe(true)
  })

  it('says so when only the time failed, and tries only that again', async () => {
    const { server, user, location } = await openSaved(USED, { [REPRICE]: ({ body }) => ((body as { preview: boolean }).preview ? COUNTED : fail('Busy.', 500)) } as Record<string, Handler>)
    await retype(user, 'Rate', '105')
    await user.click(question() as HTMLElement)
    await save(user)
    expect(await screen.findByText('The project is saved')).toBeInTheDocument()
    expect(screen.getByText('Its older time still has the old rate. Try that part again?')).toBeInTheDocument()
    server.on({ [REPRICE]: COUNTED })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(location()).toBe('/projects'))
    expect(server.calls(UPDATE)).toHaveLength(1)
    expect(server.calls(REPRICE).filter((call) => !(call.body as { preview: boolean }).preview)).toHaveLength(2)
  })

  it('leaves the older time as it is when that is fine', async () => {
    const { user, location } = await openSaved(USED, { [REPRICE]: fail('Busy.', 500) })
    await retype(user, 'Rate', '105')
    await user.click(question() as HTMLElement)
    await save(user)
    await user.click(await screen.findByRole('button', { name: 'Not now' }))
    await waitFor(() => expect(location()).toBe('/projects'))
    expect(screen.getByText('Saved.')).toBeInTheDocument()
  })
})

describe('a task that is typed by name', () => {
  it('ticks the task of the list that has that name', async () => {
    const { server, user } = await openSaved({ tasks: [projectTaskFixture()] }, { [TASKS]: json([...TASK_LIST, taskFixture({ id: 40, name: 'Filming', is_default: false })]) })
    await user.click(screen.getByRole('checkbox', { name: 'Consulting' }))
    await user.click(screen.getByRole('button', { name: 'Add a task' }))
    const dialog = within(screen.getByRole('dialog'))
    await user.type(dialog.getByRole('searchbox'), 'consulting')
    await user.click(await dialog.findByText(/Add .*consulting/))
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Consulting' })).toBeChecked())
    expect(server.calls(CREATE_TASK)).toHaveLength(0)
  })
})
