//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useContext, type ReactElement, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cx } from '../lib/cx'
import { formatNumber, MoneyFormatContext, useCents } from '../lib/money'
import { Marked } from './pen'
import './print.css'

export interface PaperProps {
  /** What the sheet is, for screen readers, such as "Invoice HS-0042". */
  label: string
  children: ReactNode
  className?: string
}

/**
 * A white sheet with a document on it. It is light in dark mode too, because it shows what the client gets. On real
 * paper it has no edge and no space around it, because the page has margins of its own.
 */
export function Paper({ label, children, className }: PaperProps) {
  return (
    <article
      aria-label={label}
      className={cx('surface-paper mx-auto w-full max-w-[800px] border border-rule !bg-sheet p-5 scheme-light md:p-14 print:max-w-none print:border-0 print:!bg-transparent print:p-0', className)}
    >
      {children}
    </article>
  )
}

/**
 * The same sheet for the printer. It is drawn outside the app's frame and shows only on paper, where it stands
 * alone. Put it beside the `Paper` that is on screen, with the same children.
 */
export function PrintedPaper(props: PaperProps): ReactElement {
  return createPortal(
    <div data-print-sheet="" className="hidden print:block">
      <Paper {...props} />
    </div>,
    document.body,
  )
}

/** One line of a document. The names are the API's. */
export interface DocumentLine {
  id: number | string
  title: string
  /** More about the line. Its line breaks are kept. */
  detail?: string
  /** 12.5 is twelve and a half. */
  quantity: number
  unit_price_cents: number
  amount_cents: number
}

/** One of the sums under the lines. */
export interface DocumentTotal {
  label: string
  amount_cents: number
  /** The one amount that matters, marked in yellow. */
  strong?: boolean
}

export interface LineTableProps {
  lines: DocumentLine[]
  totals: DocumentTotal[]
  /** The title over the quantities, such as "Hours". */
  quantityTitle?: string
}

/** What the titles of the table share. */
const TITLE = 't-label border-b-[1.5px] border-rule2 p-0 pb-[9px] text-ink2'

/** What the columns of figures share. A width is the least a column gets: a long amount makes it wider. */
const FIGURES = 'pl-4 text-right whitespace-nowrap'

/**
 * The lines of a document with their sums. It shows the amounts of the server and never works one out, because the
 * page and the PDF must not differ by a cent.
 */
export function LineTable({ lines, totals, quantityTitle = 'Qty' }: LineTableProps) {
  const cents = useCents()
  const { locale } = useContext(MoneyFormatContext)
  return (
    <div className="w-full">
      <table className="w-full border-separate border-spacing-0">
        {/* A browser repeats the titles on every printed page only when it may not break inside them. */}
        <thead className="break-inside-avoid">
          <tr>
            <th scope="col" className={cx(TITLE, 'text-left')}>
              What for
            </th>
            <th scope="col" className={cx(TITLE, FIGURES, 'w-[100px] max-md:hidden')}>
              {quantityTitle}
            </th>
            <th scope="col" className={cx(TITLE, FIGURES, 'w-[110px] max-md:hidden')}>
              Price
            </th>
            <th scope="col" className={cx(TITLE, FIGURES, 'md:w-[132px]')}>
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => {
            const quantity = formatNumber(line.quantity, locale, 2, 2)
            const price = cents(line.unit_price_cents)
            const cell = 'h-[58px] border-b border-rule p-0 py-[9px] text-ink max-md:align-top'
            return (
              <tr key={line.id} className="break-inside-avoid">
                <td className={cell}>
                  <span className="t-body-strong block [overflow-wrap:anywhere]">{line.title}</span>
                  {line.detail && <span className="t-meta mt-0.5 block whitespace-pre-line text-ink2 [overflow-wrap:anywhere]">{line.detail}</span>}
                  <span className="t-meta mt-0.5 block text-ink2 md:hidden">{`${quantity} × ${price}`}</span>
                </td>
                <td className={cx(cell, FIGURES, 't-body max-md:hidden')}>{quantity}</td>
                <td className={cx(cell, FIGURES, 't-body max-md:hidden')}>{price}</td>
                <td className={cx(cell, FIGURES, 't-money')}>{cents(line.amount_cents)}</td>
              </tr>
            )
          })}
          {lines.length === 0 && (
            <tr>
              <td colSpan={4} className="t-body h-[58px] border-b border-rule p-0 text-ink2">
                Nothing on this yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {totals.length > 0 && (
        <dl className="ml-auto w-full max-w-[320px] break-inside-avoid pt-1.5">
          {totals.map((total, index) => (
            <div
              key={`${index}-${total.label}`}
              className={cx('flex items-center justify-between gap-4', total.strong ? 'mt-1.5 min-h-[60px] border-t-[1.5px] border-rule2' : 'min-h-9')}
            >
              <dt className={total.strong ? 't-headline text-ink' : 't-body text-ink2'}>{total.label}</dt>
              <dd className={cx('whitespace-nowrap', total.strong ? 't-headline text-[26px] text-on-sun' : 't-money text-ink')}>
                <Marked on={Boolean(total.strong)} outset={6}>
                  {cents(total.amount_cents)}
                </Marked>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}
