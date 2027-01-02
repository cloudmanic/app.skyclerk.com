//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { track } from '../lib/analytics'
import { signInForTest } from '../test/render'
import { failFields, json, mockServer, page } from '../test/server'
import { createProject, getProject, listProjects, repriceProject, restoreProject, updateProject, useProject, useProjects, type ProjectInput } from './projects'
import { projectFixture, projectRowFixture, renderApiHook } from './testing'

vi.mock('../lib/analytics', () => ({ identify: vi.fn(), resetAnalytics: vi.fn(), track: vi.fn() }))

const PROJECTS = '/api/v3/1/projects'
const SITE = projectFixture()

const INPUT: ProjectInput = {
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
  tasks: [{ task_id: 31, billable: true, rate_cents: 0, budget_seconds: null, budget_cents: null }],
  members: [],
}

beforeEach(() => {
  vi.mocked(track).mockClear()
  signInForTest()
})

describe('listProjects', () => {
  it('asks for the active projects, and for as many as the server gives at once', async () => {
    const row = projectRowFixture()
    const server = mockServer({ [`GET ${PROJECTS}`]: page([row]) })
    expect((await listProjects()).items).toEqual([row])
    expect(server.requests[0].query).toEqual({ status: 'active', limit: '500' })
  })

  it('asks for what the screen wants, without spaces around the search', async () => {
    const server = mockServer({ [`GET ${PROJECTS}`]: page([]) })
    await listProjects({ status: 'all', client_id: 12, search: ' web ', today: '2027-01-11', order: 'client', sort: 'asc', page: 2, limit: 50 })
    expect(server.requests[0].query).toEqual({ status: 'all', client_id: '12', search: 'web', today: '2027-01-11', order: 'client', sort: 'asc', page: '2', limit: '50' })
  })
})

describe('getProject', () => {
  it('gets one project with its tasks and people', async () => {
    mockServer({ [`GET ${PROJECTS}/41`]: json(SITE) })
    expect(await getProject(41)).toEqual(SITE)
  })

  it('shows the names of people as they typed them', async () => {
    mockServer({ [`GET ${PROJECTS}/41`]: json(projectFixture({ members: [{ user_id: 8, name: 'Sam O&#39;Brien', rate_cents: null, budget_seconds: 3600 }] })) })
    expect((await getProject(41)).members[0].name).toBe("Sam O'Brien")
  })
})

describe('createProject', () => {
  it('sends the whole project with the id that keeps a second try from making two', async () => {
    const server = mockServer({ [`POST ${PROJECTS}`]: { status: 201, body: SITE } })
    expect(await createProject(INPUT, 'abc-1')).toEqual(SITE)
    expect(server.requests[0].body).toEqual({ ...INPUT, client_uuid: 'abc-1' })
    expect(track).toHaveBeenCalledExactlyOnceWith('project-create')
  })

  it('throws what the server said about each field and records nothing', async () => {
    mockServer({ [`POST ${PROJECTS}`]: failFields({ 'tasks.0.rate_cents': 'Too high.' }) })
    await expect(createProject(INPUT, 'abc-1')).rejects.toMatchObject({ fields: { 'tasks.0.rate_cents': 'Too high.' } })
    expect(track).not.toHaveBeenCalled()
  })
})

describe('updateProject', () => {
  it('sends the whole project, without the id of its first save', async () => {
    const server = mockServer({ [`PUT ${PROJECTS}/41`]: json(SITE) })
    expect(await updateProject(41, INPUT)).toEqual(SITE)
    expect(server.requests[0].body).toEqual(INPUT)
    expect(track).toHaveBeenCalledExactlyOnceWith('project-update')
  })
})

describe('restoreProject', () => {
  it('returns the project as it is after that', async () => {
    mockServer({ [`POST ${PROJECTS}/41/restore`]: json(SITE) })
    expect((await restoreProject(41)).archived_at).toBeNull()
    expect(track).toHaveBeenCalledExactlyOnceWith('project-restore')
  })
})

describe('repriceProject', () => {
  const RESULT = { entries: 14, difference_cents: 42000, skipped: { invoiced: 12, locked: 0 } }

  it('counts with the rates on screen, and records nothing for it', async () => {
    const server = mockServer({ [`POST ${PROJECTS}/41/reprice`]: json(RESULT) })
    const rates = { type: 'time_materials', bill_by: 'project', rate_cents: 10500, tasks: [], members: [] } as const
    expect(await repriceProject(41, { from: '2027-01-04', preview: true, ...rates, tasks: [], members: [] })).toEqual(RESULT)
    expect(server.requests[0].body).toEqual({ from: '2027-01-04', preview: true, ...rates })
    expect(track).not.toHaveBeenCalled()
  })

  it('changes the time with the saved rates, and sends no others', async () => {
    const server = mockServer({ [`POST ${PROJECTS}/41/reprice`]: json(RESULT) })
    await repriceProject(41, { from: '', preview: false })
    expect(server.requests[0].body).toEqual({ from: '', preview: false })
    expect(track).toHaveBeenCalledExactlyOnceWith('project-reprice')
  })
})

describe('useProjects', () => {
  it('loads a page of projects', async () => {
    mockServer({ [`GET ${PROJECTS}`]: page([projectRowFixture()], { total: 9, lastPage: false }) })
    const { result } = renderApiHook(() => useProjects({ client_id: 12 }))
    await waitFor(() => expect(result.current.data?.items).toHaveLength(1))
    expect(result.current.data?.total).toBe(9)
  })
})

describe('useProject', () => {
  it('loads the project, and nothing while the id is not known', async () => {
    const server = mockServer({ [`GET ${PROJECTS}/41`]: json(SITE) })
    const { result, rerender } = renderApiHook(() => useProject(null))
    expect(result.current.fetchStatus).toBe('idle')
    rerender()
    expect(server.requests).toHaveLength(0)
    const known = renderApiHook(() => useProject(41))
    await waitFor(() => expect(known.result.current.data).toEqual(SITE))
  })
})
