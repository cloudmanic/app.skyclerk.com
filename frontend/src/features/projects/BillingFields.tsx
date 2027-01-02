//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useContext, type ReactNode } from 'react'
import type { BillBy, ProjectType } from '../../api/types'
import { RadioGroup, type RadioOption } from '../../design/choices'
import { FormSection } from '../../design/groups'
import { MoneyField, writeCents } from '../../design/numbers'
import { MoneyFormatContext, useCents } from '../../lib/money'
import { billByOf, chooseBillBy, chooseType, rateBefore } from './projectDraft'
import type { ProjectForm } from './useProjectForm'

/** What to say where a rate is blank. It is allowed, so it is a hint and not an error. */
export const NO_RATE = 'Without a rate, these hours are worth nothing.'

interface BillingFieldsProps {
  form: ProjectForm
  /** True when something was invoiced, which keeps the project from becoming free. */
  hasInvoices: boolean
  /** What stands under the last section: the choice to change older time. */
  children?: ReactNode
}

/**
 * How the client pays for a project: by the hour, one fee, or nothing. For hours it also asks where the rate comes from.
 */
export function BillingFields({ form, hasInvoices, children }: BillingFieldsProps) {
  const { draft, change, problemAt, isLocked } = form
  const types: Array<RadioOption<ProjectType>> = [
    { value: 'time_materials', label: 'Hourly', detail: 'Bill the hours you track at a rate.', disabled: isLocked },
    { value: 'fixed_fee', label: 'Fixed fee', detail: 'One price, whatever the hours.', disabled: isLocked },
    { value: 'non_billable', label: 'Not billed', detail: 'Your own work, or a favor.', disabled: isLocked || hasInvoices },
  ]
  return (
    <>
      <div>
        <FormSection title="How do you bill this project?" hint={hasInvoices ? 'This project has invoices, so it cannot change to Not billed.' : undefined}>
          <RadioGroup label="How do you bill this project?" look="cards" value={draft.type} options={types} onChange={(type) => change((now) => chooseType(now, type))} problem={problemAt('type')} />
        </FormSection>
        {draft.type === 'non_billable' && children}
      </div>
      {draft.type !== 'non_billable' && (
        <div>
          {draft.type === 'time_materials' ? <RateSection form={form} /> : <FeeSection form={form} />}
          {children}
        </div>
      )}
    </>
  )
}

/**
 * Where the rate of an hour comes from. A business with one person is not asked about people.
 */
function RateSection({ form }: { form: ProjectForm }) {
  const { draft, change, problemAt, isLocked } = form
  const billBy = billByOf(draft)
  const options: Array<RadioOption<BillBy>> = [
    { value: 'project', label: 'One rate for the whole project', detail: 'Every billable hour costs the same.', disabled: isLocked, below: billBy === 'project' && <RateField form={form} /> },
    { value: 'task', label: 'A rate per task', detail: billBy === 'task' ? 'Set each one in the list of tasks.' : 'Design and meetings can cost different amounts.', disabled: isLocked },
  ]
  if (draft.hasPeople) options.push({ value: 'person', label: 'A rate per person', detail: billBy === 'person' ? 'Set each one in the list of people.' : 'Each person can cost a different amount.', disabled: isLocked })
  return (
    <FormSection title="Rate" hint={billBy === 'none' ? 'This project has no rate yet.' : undefined}>
      <RadioGroup label="Rate" value={billBy === 'none' ? null : billBy} options={options} onChange={(next) => change((now) => chooseBillBy(now, next))} problem={problemAt('billBy')} />
    </FormSection>
  )
}

/**
 * The one rate of a project. It tells what the rate was, so that a wrong key is noticed.
 */
function RateField({ form }: { form: ProjectForm }) {
  const format = useContext(MoneyFormatContext)
  const cents = useCents()
  const before = rateBefore(form.start, form.draft, 'rate')
  const hints = [before !== null && `Was ${cents(before)}.`, form.draft.rateCents === null ? NO_RATE : before !== null && 'New time uses the new rate.']
  return <MoneyField label="Rate" suffix="an hour" placeholder={writeCents(0, format)} allowsNegative hint={hints.filter(Boolean).join(' ') || undefined} {...form.number('rate')} />
}

/**
 * The price of a project with a fixed fee. It can be decided later.
 */
function FeeSection({ form }: { form: ProjectForm }) {
  const format = useContext(MoneyFormatContext)
  return (
    <FormSection title="Fee" hint="What you will invoice in total. Your hours are still tracked, so you can see how it is going.">
      <MoneyField label="Fee" placeholder={writeCents(0, format)} hint={form.draft.feeCents === null ? 'You can fill this in later.' : undefined} {...form.number('fee')} />
    </FormSection>
  )
}
