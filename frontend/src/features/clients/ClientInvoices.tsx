//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useContext } from 'react'
import { Link } from 'react-router'
import { getPage } from '../../api/normalize'
import { useAccountQuery } from '../../api/query'
import { TextLink } from '../../design/buttons'
import { RowGroup } from '../../design/groups'
import { DayMark, ListRow, ROW_PRESS } from '../../design/rows'
import { SectionState } from '../../design/states'
import { StatusWord } from '../../design/status'
import { daysBetween, formatDateBrief, parseDay, parseMoment, toDayString } from '../../lib/dates'
import { formatCents, MoneyFormatContext } from '../../lib/money'
import { plural } from '../../lib/text'

/** What a row needs to know about an invoice. */
export interface ClientInvoice {
  id: number
  number: string
  subject: string
  state: 'draft' | 'open' | 'paid' | 'closed'
  /** The word people read, such as `viewed` or `late`. The server works it out. */
  display_status: string
  is_late: boolean
  days_late: number
  issue_date: string
  due_date: string | null
  currency: string
  total_cents: number
  paid_cents: number
  due_cents: number
  /** The day of the last payment. */
  paid_on: string | null
  /** When the rest of it was written off. */
  closed_at: string | null
}

/** How many invoices the page shows. The rest is behind "See all". */
const SHOWN = 10

/**
 * Says where an invoice stands, for the line under its amount.
 */
export function invoiceLine(invoice: ClientInvoice, writeMoney: (cents: number) => string, today: string = toDayString(new Date())): string {
  const day = parseDay(invoice.paid_on)
  const end = parseMoment(invoice.closed_at)
  if (invoice.state === 'draft') return 'not sent yet'
  if (invoice.state === 'paid') return day ? `paid ${formatDateBrief(day)}` : 'paid'
  if (invoice.state === 'closed') return end ? `written off ${formatDateBrief(end)}` : 'written off'
  const left = invoice.paid_cents > 0 ? [`${writeMoney(invoice.due_cents)} left`] : []
  const days = invoice.due_date ? daysBetween(today, invoice.due_date) : Number.NaN
  if (invoice.is_late) left.push(`${plural(invoice.days_late, 'day')} late`)
  else if (days <= 0) left.push('due today')
  else if (days === 1) left.push('due tomorrow')
  else if (days > 1) left.push(`due in ${days} days`)
  return left.join(' · ')
}

/**
 * The newest invoices of a client on its page.
 */
export function ClientInvoices({ clientId }: { clientId: number }) {
  const invoices = useAccountQuery(['invoices', 'client', clientId], async () => (await getPage<ClientInvoice>('/invoices', { client_id: clientId, limit: SHOWN })).items)
  const list = invoices.data
  return (
    <RowGroup
      title="Invoices"
      trailing={
        Boolean(list?.length) && (
          <TextLink to={`/invoices?tab=all&client=${clientId}`} className="-mb-[11px]">
            See all
          </TextLink>
        )
      }
    >
      {list?.map((invoice) => (
        <InvoiceRow key={invoice.id} invoice={invoice} />
      ))}
      {list?.length === 0 && <ListRow title="No invoices yet" />}
      {!list && <SectionState onRetry={invoices.isError ? () => void invoices.refetch() : undefined} />}
    </RowGroup>
  )
}

/**
 * One invoice, which opens its page. Its amounts are in the currency it was made in.
 */
function InvoiceRow({ invoice }: { invoice: ClientInvoice }) {
  const format = useContext(MoneyFormatContext)
  const date = parseDay(invoice.issue_date)
  /** Writes an amount of this invoice. */
  const writeMoney = (cents: number) => formatCents(cents, { format: { ...format, currency: invoice.currency } })
  return (
    <Link to={`/invoices/${invoice.id}`} className={ROW_PRESS}>
      <ListRow
        title={invoice.number}
        subtitle={[date && formatDateBrief(date), invoice.subject].filter(Boolean).join(' · ')}
        leading={date && <DayMark date={date} />}
        trailing={
          <span className="flex shrink-0 items-center gap-4">
            <StatusWord kind="invoice" status={invoice.display_status} />
            <span className="text-right">
              <span className="t-money block text-ink">{writeMoney(invoice.total_cents)}</span>
              <span className={`t-meta mt-1 block ${invoice.is_late ? 'text-out' : 'text-ink2'}`}>{invoiceLine(invoice, writeMoney)}</span>
            </span>
          </span>
        }
      />
    </Link>
  )
}
