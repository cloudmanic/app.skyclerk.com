//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useContext } from 'react'
import { DurationField } from '../../design/duration'
import { SectionLabel } from '../../design/groups'
import { Avatar } from '../../design/marks'
import { MoneyField, writeCents } from '../../design/numbers'
import { DataTable, type Column } from '../../design/table'
import { formatDuration } from '../../lib/duration'
import { MoneyFormatContext, useCents } from '../../lib/money'
import { NO_RATE } from './BillingFields'
import { asksBudgetFor, asksRateFor, BUDGET_TOO_LARGE, budgetTotal, hourlyRateAt, MAX_BUDGET_SECONDS, rateBefore, UNREADABLE_HOURS, type PersonRow } from './projectDraft'
import type { ProjectForm } from './useProjectForm'

/**
 * The people of the business, for a project where each has a rate or hours of their own. It is drawn only then, with
 * only the columns that are needed, because nobody has to be put on a project to work on it.
 */
export function ProjectPeopleTable({ form }: { form: ProjectForm }) {
  const format = useContext(MoneyFormatContext)
  const cents = useCents()
  const { draft, number } = form
  const hasRates = asksRateFor(draft, 'person')
  const hasHours = asksBudgetFor(draft, 'person') !== null
  const stacks = hasRates && hasHours
  if (!hasRates && !hasHours) return null

  const columns: Column<PersonRow>[] = [
    {
      id: 'person',
      title: 'Person',
      cell: (person) => (
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={person.name} />
          <div className="min-w-0">
            <span className="t-name block break-words text-ink">{person.isMe ? `${person.name} (you)` : person.name}</span>
            {person.isArchived && <span className="t-meta block text-ink2">Archived</span>}
          </div>
        </div>
      ),
    },
  ]
  if (hasRates) {
    columns.push({
      id: 'rate',
      title: 'Rate an hour',
      align: 'right',
      width: '128px',
      stacks,
      cell: (person) => {
        const before = rateBefore(form.start, draft, `person.${person.userId}.rate`)
        return (
          <MoneyField
            bare
            label={`Rate an hour for ${person.name}`}
            placeholder={person.ownRateCents === null ? 'own rate' : writeCents(person.ownRateCents, format)}
            allowsNegative
            hint={before === null ? undefined : `Was ${cents(before)}`}
            {...number(`person.${person.userId}.rate`)}
          />
        )
      },
    })
  }
  if (hasHours) {
    columns.push({
      id: 'hours',
      title: 'Hours',
      align: 'right',
      width: '104px',
      stacks,
      cell: (person) => (
        <DurationField
          bare="table"
          label={`Hours for ${person.name}`}
          format={form.timeFormat}
          placeholder="none"
          max={MAX_BUDGET_SECONDS}
          tooMuch={BUDGET_TOO_LARGE}
          unreadable={UNREADABLE_HOURS}
          {...number(`person.${person.userId}.seconds`)}
        />
      ),
      total: <span className="t-money">{formatDuration(budgetTotal(draft, 'person'), form.timeFormat)}</span>,
    })
  }

  const isWithoutRate = hasRates && draft.people.some((person) => hourlyRateAt(draft, `person.${person.userId}.rate`) === 0)
  return (
    <section className="w-full">
      <SectionLabel trailing={<span className="t-meta text-right text-ink2">Everyone can track time here</span>}>People</SectionLabel>
      <DataTable label="People" columns={columns} rows={draft.people} rowKey={(person) => person.userId} sticky={false} totalTitle={hasHours ? 'Total budget' : undefined} />
      {hasRates && <p className="t-small mt-3 max-w-prose text-ink2">{`A pale rate is the person's own. Type over it to use another one here.${isWithoutRate ? ` ${NO_RATE}` : ''}`}</p>}
    </section>
  )
}
