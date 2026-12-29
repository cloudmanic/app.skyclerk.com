//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { Link } from 'react-router'
import { contactName } from '../../api/contacts'
import type { LedgerEntry } from '../../api/types'
import { CheckMark } from '../../design/fields'
import { RowGroup } from '../../design/groups'
import { MoneyText } from '../../design/marks'
import { LedgerRow, ROW_PRESS } from '../../design/rows'
import { cx } from '../../lib/cx'
import { useMoney } from '../../lib/money'
import { entryDay, type LedgerMonth } from './months'
import type { Selection } from './selection'

interface LedgerMonthsProps {
  months: LedgerMonth[]
  /** The entry that is open beside the list, if any. */
  openId: number | null
  /** The query of the address, which an opened entry keeps so the list beside it stays as it is. */
  search: string
  /** The ticked rows while rows are being picked, or null when a click opens an entry. */
  selection: Selection | null
  onToggle: (id: number) => void
  /** Runs right before an entry is opened. */
  onOpen?: () => void
}

/**
 * The ledger's rows under a heading for each month, with what the month came to at the end of its heading.
 * A row opens its entry, or ticks it while rows are being picked.
 */
export function LedgerMonths({ months, openId, search, selection, onToggle, onOpen }: LedgerMonthsProps) {
  const money = useMoney()

  /** Draws one entry as a link to it, or as a checkbox while picking. */
  function row(entry: LedgerEntry) {
    const name = contactName(entry.contact) || 'No name'
    const isOpen = entry.id === openId
    const line = (
      <LedgerRow
        name={name}
        avatarUrl={entry.contact?.avatar_url}
        amount={entry.amount}
        date={entryDay(entry)}
        meta={entry.category?.name ?? ''}
        labels={entry.labels.map((label) => label.name)}
        attachments={entry.files.length}
        open={isOpen && !selection}
        leading={selection ? <CheckMark on={selection.has(entry.id)} /> : undefined}
      />
    )
    if (selection) {
      return (
        <label key={entry.id} className={cx(ROW_PRESS, 'cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-pen')} data-testid={`entry-${entry.id}`}>
          <input type="checkbox" className="sr-only" checked={selection.has(entry.id)} onChange={() => onToggle(entry.id)} aria-label={`${name}, ${money(entry.amount, { sign: 'both' })}`} />
          {line}
        </label>
      )
    }
    return (
      <Link key={entry.id} to={{ pathname: `/ledger/${entry.id}`, search }} onClick={onOpen} aria-current={isOpen ? 'true' : undefined} className={ROW_PRESS} data-testid={`entry-${entry.id}`}>
        {line}
      </Link>
    )
  }

  return (
    <div className="flex flex-col gap-[26px]">
      {months.map((month) => (
        <RowGroup
          key={month.id}
          title={month.name}
          detail={month.year}
          current={month.current}
          trailing={month.net === null ? undefined : <MoneyText amount={month.net} className="pb-0.5" />}
        >
          {month.entries.map(row)}
        </RowGroup>
      ))}
    </div>
  )
}
