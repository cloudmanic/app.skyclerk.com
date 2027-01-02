//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { projectRowFixture } from '../../api/testing'
import type { ProjectRow } from '../../api/types'
import { formatCents } from '../../lib/money'
import { budgetText, hoursText, TYPE_WORDS } from './projectText'

describe('TYPE_WORDS', () => {
  it('has the word for each type', () => {
    expect(TYPE_WORDS).toEqual({ time_materials: 'Hourly', fixed_fee: 'Fixed fee', non_billable: 'Not billed' })
  })
})

describe('hoursText', () => {
  it.each([
    [216000, '60 hours', '60 hours'],
    [5400, '1.5 hours', '1:30 hours'],
    [3600, '1 hour', '1 hour'],
    [1200, '0.33 hours', '0:20 hours'],
    [0, '0 hours', '0 hours'],
    [4320000, '1,200 hours', '1,200 hours'],
  ])('writes %i seconds as %s or %s', (seconds, decimal, hhmm) => {
    expect(hoursText(seconds, 'decimal')).toBe(decimal)
    expect(hoursText(seconds, 'hhmm')).toBe(hhmm)
  })
})

describe('budgetText', () => {
  it.each<[Partial<ProjectRow>, string]>([
    [{ budget_by: 'none', budget_seconds: 3600 }, 'No budget'],
    [{ budget_by: 'project_hours', budget_seconds: 216000 }, '60 hours'],
    [{ budget_by: 'task_hours', budget_seconds: 36000, budget_is_monthly: true }, '10 hours a month'],
    [{ budget_by: 'person_hours', budget_seconds: 5400 }, '1.5 hours'],
    [{ budget_by: 'project_fees', budget_cents: 600000 }, '$6,000.00'],
    [{ budget_by: 'task_fees', budget_cents: 50000, budget_is_monthly: true }, '$500.00 a month'],
  ])('writes %o as "%s"', (budget, text) => {
    expect(budgetText(projectRowFixture(budget), (cents) => formatCents(cents), 'decimal')).toBe(text)
  })

  it('writes hours the way the business does', () => {
    expect(budgetText(projectRowFixture({ budget_by: 'person_hours', budget_seconds: 5400 }), (cents) => formatCents(cents), 'hhmm')).toBe('1:30 hours')
  })
})
