//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { track } from '../lib/analytics'
import { api, type Page } from '../lib/api'
import { decodeEntities } from '../lib/text'
import { getPage } from './normalize'
import { useAccountQuery, type ReadOptions } from './query'
import type { Project, ProjectMember, ProjectRow, ProjectTask, ProjectType } from './types'

/** Which projects of the business to list. */
export type ProjectStatus = 'active' | 'archived' | 'all'

/** Which projects to list. */
export interface ProjectListParams {
  status?: ProjectStatus
  client_id?: number
  type?: ProjectType
  /** Finds projects whose name, code or client holds this text. */
  search?: string
  /** A day such as "2027-01-11". Its month is the one of `month_seconds`. */
  today?: string
  /** `client` sorts by the name of the client, and then of the project. */
  order?: 'client' | 'name' | 'id' | 'created_at' | 'updated_at'
  sort?: 'asc' | 'desc'
  page?: number
  limit?: number
}

/** The most projects the server puts on one page. */
export const PROJECTS_PAGE_SIZE = 500

/** A task of a project as it is sent. The rest of it belongs to the business. */
export type ProjectTaskInput = Pick<ProjectTask, 'task_id' | 'billable' | 'rate_cents' | 'budget_seconds' | 'budget_cents'>

/** A person with a rate or hours of their own, as they are sent. */
export type ProjectMemberInput = Pick<ProjectMember, 'user_id' | 'rate_cents' | 'budget_seconds'>

/** Everything about a project that can be saved. The server replaces all of it, so all of it is always sent. */
export interface ProjectInput
  extends Pick<
    Project,
    | 'name'
    | 'code'
    | 'notes'
    | 'starts_on'
    | 'ends_on'
    | 'type'
    | 'bill_by'
    | 'rate_cents'
    | 'fee_cents'
    | 'fee_schedule'
    | 'budget_by'
    | 'budget_seconds'
    | 'budget_cents'
    | 'budget_is_monthly'
    | 'budget_includes_non_billable'
    | 'budget_includes_expenses'
    | 'budget_alert_enabled'
    | 'budget_alert_percent'
  > {
  client_id: number
  /** The tasks that are on the project. One that is left out leaves it, and its time stays. */
  tasks: ProjectTaskInput[]
  members: ProjectMemberInput[]
}

/** The settings that decide what an hour is worth, as they are on screen and not saved yet. */
export interface UnsavedRates extends Pick<ProjectInput, 'type' | 'bill_by' | 'rate_cents'> {
  tasks: Array<Pick<ProjectTaskInput, 'task_id' | 'billable' | 'rate_cents'>>
  members: Array<Pick<ProjectMemberInput, 'user_id' | 'rate_cents'>>
}

/**
 * Which time gets the rates of now. `from` is the first day, and blank is all time that is not billed. A preview
 * changes nothing, and only a preview may hold rates that are not saved.
 */
export type RepriceInput = { from: string; preview: false } | ({ from: string; preview: true } & UnsavedRates)

/** What a reprice changed, or what it would change. */
export interface RepriceResult {
  entries: number
  /** How much more the time is worth, or less when it is below zero. */
  difference_cents: number
  /** How many entries would change, but may not. */
  skipped: { invoiced: number; locked: number }
}

/**
 * Gets one page of the projects: the active ones, by client, unless asked otherwise.
 */
export function listProjects({ status = 'active', limit = PROJECTS_PAGE_SIZE, search, ...rest }: ProjectListParams = {}): Promise<Page<ProjectRow>> {
  return getPage<ProjectRow>('/projects', { ...rest, status, limit, search: search?.trim() })
}

/**
 * Shows the names of the people on a project as they typed them, as `listMembers` does.
 */
function cleanProject(raw: Project): Project {
  return { ...raw, members: raw.members.map((member) => ({ ...member, name: decodeEntities(member.name) })) }
}

/**
 * Gets one project with its tasks and people.
 */
export async function getProject(id: number): Promise<Project> {
  return cleanProject(await api.get<Project>(`/projects/${id}`))
}

/**
 * Adds a project. The same `clientUuid` again returns the project that was made the first time, as it is now, so a try
 * after a lost reply makes no second one.
 */
export async function createProject(project: ProjectInput, clientUuid: string): Promise<Project> {
  const saved = cleanProject(await api.post<Project>('/projects', { ...project, client_uuid: clientUuid }))
  track('project-create')
  return saved
}

/**
 * Saves a project. The whole project has to be passed, not only what changed.
 */
export async function updateProject(id: number, project: ProjectInput): Promise<Project> {
  const saved = cleanProject(await api.put<Project>(`/projects/${id}`, project))
  track('project-update')
  return saved
}

/**
 * Brings an archived project back. The server refuses it while its client is archived, and when the client has another
 * active project with the name.
 */
export async function restoreProject(id: number): Promise<Project> {
  const saved = cleanProject(await api.post<Project>(`/projects/${id}/restore`))
  track('project-restore')
  return saved
}

/**
 * Gives the time of a project that is not billed the rates of now, or counts what that would change.
 */
export async function repriceProject(id: number, input: RepriceInput): Promise<RepriceResult> {
  const result = await api.post<RepriceResult>(`/projects/${id}/reprice`, input)
  if (!input.preview) track('project-reprice')
  return result
}

/**
 * One page of the projects. `refresh('projects')` loads them again.
 */
export function useProjects(params: ProjectListParams = {}, options?: ReadOptions) {
  return useAccountQuery(['projects', 'list', params], () => listProjects(params), options)
}

/**
 * One project. It waits until the id is known.
 */
export function useProject(id: number | null | undefined, options: ReadOptions = {}) {
  return useAccountQuery(['projects', 'one', id], () => getProject(Number(id)), { ...options, enabled: Boolean(id) && (options.enabled ?? true) })
}
