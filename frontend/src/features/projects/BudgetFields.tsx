//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useContext } from 'react'
import { Toggle } from '../../design/choices'
import { DurationField } from '../../design/duration'
import { FormSection } from '../../design/groups'
import { MoneyField, PercentField, writeCents } from '../../design/numbers'
import { SelectField, type SelectOption } from '../../design/select'
import { MoneyFormatContext } from '../../lib/money'
import { BUDGET_TOO_LARGE, chooseBudget, coversOf, MAX_BUDGET_SECONDS, offersMoney, UNREADABLE_HOURS, type BudgetKind, type Covers } from './projectDraft'
import { NO_BUDGET } from './projectText'
import type { ProjectForm } from './useProjectForm'

/**
 * How many hours or how much money the work may take, and when somebody should hear about it. Numbers for each task or
 * person are typed in their lists.
 */
export function BudgetFields({ form }: { form: ProjectForm }) {
  const format = useContext(MoneyFormatContext)
  const { draft, change, number, problemAt, isLocked } = form
  const { budgetKind: kind, isMonthly } = draft
  const covers = coversOf(draft)
  const suffix = isMonthly ? 'a month' : undefined

  const kinds: Array<SelectOption<BudgetKind>> = [
    { value: 'none', label: NO_BUDGET },
    { value: 'hours', label: 'Hours' },
  ]
  if (offersMoney(draft) || kind === 'money') kinds.push({ value: 'money', label: 'Money' })

  const parts: Array<SelectOption<Covers>> = [
    { value: 'project', label: 'The whole project' },
    { value: 'task', label: 'Each task' },
  ]
  if (draft.hasPeople && kind === 'hours') parts.push({ value: 'person', label: 'Each person' })
  const where = covers === 'project' ? undefined : `Set the ${kind === 'hours' ? 'hours' : 'amounts'} in the list of ${covers === 'task' ? 'tasks' : 'people'}.`

  return (
    <FormSection title="Budget">
      <SelectField
        label="Budget"
        value={kind}
        options={kinds}
        onChange={(next) => change((now) => chooseBudget(now, next))}
        hint={draft.hasDroppedBudget ? 'Budgets in money need an hourly rate.' : undefined}
        problem={problemAt('budget')}
        disabled={isLocked}
      />
      {kind === 'hours' && covers === 'project' && (
        <DurationField
          label="Hours"
          format={form.timeFormat}
          max={MAX_BUDGET_SECONDS}
          tooMuch={BUDGET_TOO_LARGE}
          unreadable={UNREADABLE_HOURS}
          suffix={suffix}
          hint="Type 30, or 1:30 for an hour and a half."
          {...number('hours')}
        />
      )}
      {kind === 'money' && covers === 'project' && (
        <MoneyField
          label="Amount"
          placeholder={writeCents(0, format)}
          suffix={suffix}
          // Another app can give a fixed fee a budget without an amount, which is then the fee.
          hint={draft.type === 'fixed_fee' && draft.feeCents && !draft.cents ? 'Blank means the fee.' : undefined}
          {...number('amount')}
        />
      )}
      {kind !== 'none' && <SelectField label="Covers" value={covers} options={parts} onChange={(next) => change((now) => ({ ...now, covers: next }))} hint={where} problem={problemAt('covers')} disabled={isLocked} />}
      {kind !== 'none' && (
        <Toggle label="Start over every month" detail="On the 1st. Nothing carries over." checked={isMonthly} onChange={(next) => change((now) => ({ ...now, isMonthly: next }))} disabled={isLocked} />
      )}
      {kind === 'hours' && draft.type !== 'non_billable' && (
        <Toggle label="Count non-billable time" checked={draft.countsNonBillable} onChange={(next) => change((now) => ({ ...now, countsNonBillable: next }))} disabled={isLocked} />
      )}
      {kind !== 'none' && (
        <Toggle
          label="Email me when it is nearly used up"
          detail={isMonthly ? 'Once a month.' : 'Once for each budget.'}
          checked={draft.isAlertOn}
          onChange={(next) => change((now) => ({ ...now, isAlertOn: next }))}
          disabled={isLocked}
        />
      )}
      {kind !== 'none' && draft.isAlertOn && <PercentField label="At" decimals={0} suffix="% of the budget" {...number('percent')} />}
    </FormSection>
  )
}
