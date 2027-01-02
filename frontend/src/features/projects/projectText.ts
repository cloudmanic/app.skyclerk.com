//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import type { ProjectRow, ProjectType } from '../../api/types'

/** How each type of project is paid, in the words of every screen. */
export const TYPE_WORDS: Record<ProjectType, string> = { time_materials: 'Hourly', fixed_fee: 'Fixed fee', non_billable: 'Not billed' }

/** What a budget is called when there is none. */
export const NO_BUDGET = 'No budget'

/**
 * Writes hours for a sentence, without zeros they do not need: "60 hours", "1.5 hours".
 */
export function hoursText(seconds: number): string {
  const hours = (Math.round(seconds / 36) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })
  return `${hours} ${hours === '1' ? 'hour' : 'hours'}`
}

/**
 * Says how large the budget of a project is: "60 hours", "$500.00 a month" or "No budget". It takes the project from a
 * list, because only there the amounts are the sum of the parts. `cents` writes money the way the business does.
 */
export function budgetText(project: Pick<ProjectRow, 'budget_by' | 'budget_seconds' | 'budget_cents' | 'budget_is_monthly'>, cents: (cents: number) => string): string {
  if (project.budget_by === 'none') return NO_BUDGET
  const isMoney = project.budget_by === 'project_fees' || project.budget_by === 'task_fees'
  const size = isMoney ? cents(project.budget_cents) : hoursText(project.budget_seconds)
  return project.budget_is_monthly ? `${size} a month` : size
}
