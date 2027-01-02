//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { taskFixture } from '../../api/testing'
import type { Task } from '../../api/types'
import type { Handler } from '../../test/server'
import { at } from '../more/testData'

/** The endpoint that lists the tasks of the test business. */
export const TASKS = `GET ${at('/tasks')}`
export const CREATE = `POST ${at('/tasks')}`

/** A task on every new project, with a rate. Three of the eight projects do not have it. */
export const CONSULTING: Task = taskFixture()

/** A task on every new project, without a rate. */
export const DESIGN: Task = taskFixture({ id: 32, name: 'design', default_rate_cents: 0 })

/** A task for some projects, which nobody pays for. */
export const TRAVEL: Task = taskFixture({ id: 33, name: 'Travel', billable_by_default: false, default_rate_cents: 0, is_default: false, active_project_count: 0, missing_project_count: 8 })

/** A task for some projects, with a rate. */
export const ADVICE: Task = taskFixture({ id: 34, name: 'Advice', default_rate_cents: 9550, is_default: false })

/** A task that was archived. */
export const PRINTING: Task = taskFixture({ id: 35, name: 'Printing', archived_at: '2026-12-02T12:00:00Z' })

/** All tasks of the test business, in no order. */
export const ALL_TASKS: Task[] = [TRAVEL, DESIGN, PRINTING, CONSULTING, ADVICE]

/**
 * Answers a new task as the server does: with the task as sent. The ids count up from 50.
 */
export function addsTasks(): Handler {
  let id = 50
  return ({ body }) => ({ status: 201, body: taskFixture({ active_project_count: 0, missing_project_count: 8, ...(body as Partial<Task>), id: id++ }) })
}
