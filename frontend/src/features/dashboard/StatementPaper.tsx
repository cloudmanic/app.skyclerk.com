//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { createPortal } from 'react-dom'
import type { NameAmount } from '../../api/types'
import { RowGroup } from '../../design/groups'
import { MoneyText, type MoneyFlow } from '../../design/marks'
import '../../design/print.css'
import { rangeText, type DayRange } from './ranges'
import { lineName, type Statement } from './statement'

interface StatementPaperProps {
  statement: Statement
  range: DayRange
  businessName: string
  /** Names the document under the business, for a sheet that stands alone on paper. */
  titled?: boolean
}

/**
 * The statement as it is printed: whose it is and for which days, the two halves, and the result between a firm
 * rule and a double one.
 */
export function StatementPaper({ statement, range, businessName, titled = false }: StatementPaperProps) {
  return (
    <article className="flex flex-col gap-[26px]" data-testid="statement">
      <header className="flex flex-col gap-1">
        <h2 className="t-headline text-ink">{businessName}</h2>
        <p className="t-label text-ink2">{titled ? `Income Statement, ${rangeText(range)}` : rangeText(range)}</p>
      </header>
      <Half title="Income" rows={statement.income} totalTitle="Total income" total={statement.totalIncome} flow="in" />
      <Half title="Expenses" rows={statement.expenses} totalTitle="Total expenses" total={statement.totalExpenses} flow="out" />
      <div
        className="relative flex min-h-[60px] items-center gap-3 border-t-[1.5px] border-rule2 pb-1 after:absolute after:inset-x-0 after:bottom-0 after:h-[6px] after:border-y-[1.5px] after:border-rule2"
        data-testid="statement-profit"
      >
        <span className="t-headline min-w-0 flex-1 text-ink">{statement.profit < 0 ? 'Loss' : 'Profit'}</span>
        <span className="t-money-big">
          <MoneyText amount={statement.profit} sign="negative" className="!text-[26px] ![font:inherit]" />
        </span>
      </div>
    </article>
  )
}

interface HalfProps {
  title: string
  rows: NameAmount[]
  totalTitle: string
  total: number
  flow: MoneyFlow
}

/**
 * One half of the statement: a heading, a ruled line per category, and the total under a firm rule.
 */
function Half({ title, rows, totalTitle, total, flow }: HalfProps) {
  return (
    <div data-testid={`statement-${flow === 'in' ? 'income' : 'expenses'}`}>
      <RowGroup title={title}>
        {rows.length === 0 && (
          <div className="flex min-h-[42px] items-center gap-3 py-1.5 text-ink2">
            <span className="t-body min-w-0 flex-1">None</span>
          </div>
        )}
        {rows.map((row) => (
          <div key={row.name} className="flex min-h-[42px] break-inside-avoid items-center gap-3 py-1.5" data-testid="statement-line">
            <span className="t-body line-clamp-2 min-w-0 flex-1 text-ink">{lineName(row.name)}</span>
            <MoneyText amount={row.amount} sign="negative" tone={flow} className="!font-semibold" />
          </div>
        ))}
        {/* The firm rule that closes a column of figures lies over the thin one of the line before. */}
        <div className="relative flex min-h-12 break-inside-avoid items-center gap-3 before:absolute before:inset-x-0 before:-top-px before:h-[1.5px] before:bg-rule2" data-testid="statement-total">
          <span className="t-name min-w-0 flex-1 text-ink">{totalTitle}</span>
          <span className="t-money-big">
            <MoneyText amount={total} sign="negative" tone={flow} className="!text-[18px] ![font:inherit]" />
          </span>
        </div>
      </RowGroup>
    </div>
  )
}

/**
 * The statement laid out for a sheet of paper: no buttons, no dark field, ink on white whatever the screen's
 * mode. It is drawn outside the app's frame and shows only on paper, where it stands alone.
 */
export function PrintedStatement(props: Omit<StatementPaperProps, 'titled'>) {
  return createPortal(
    <div data-print-sheet="" data-testid="statement-print-sheet" className="surface-paper hidden scheme-light !bg-transparent print:block">
      <StatementPaper {...props} titled />
    </div>,
    document.body,
  )
}
