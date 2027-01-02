//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { Link } from 'react-router'
import { cx } from '../lib/cx'

/** One column of a `DataTable`. */
export interface Column<Row> {
  id: string
  title: string
  /** What the column shows of a row. Plain text in the first column is drawn as a name. */
  cell: (row: Row) => ReactNode
  /** Numbers and money go right, so that their digits line up. */
  align?: 'left' | 'right'
  /** A CSS width. Columns without one share what is left. */
  width?: string
  sortable?: boolean
  /** The cell in the totals row. Plain text is drawn big, as money is. Wrap a count or hours in `t-money`. */
  total?: ReactNode
  /** Leaves the column out under 900px. */
  hidesWhenNarrow?: boolean
  /** Keeps the title for screen readers only, as for a column of menus. */
  hidesTitle?: boolean
}

/** Which column the rows are sorted by, and which way. */
export interface TableSort {
  id: string
  direction: 'asc' | 'desc'
}

export interface DataTableProps<Row> {
  /** Names the table for screen readers. */
  label: string
  columns: Column<Row>[]
  rows: Row[]
  rowKey: (row: Row) => string | number
  /** Names the row's press target. Needed with `rowTo` or `onRowPress`. */
  rowLabel?: (row: Row) => string
  /** Makes each row a link. */
  rowTo?: (row: Row) => string
  /** Makes each row a button. Do not pass it together with `rowTo`. */
  onRowPress?: (row: Row) => void
  sort?: TableSort
  /** Hears which sorting was asked for. The table never sorts; the screen or the server does. */
  onSort?: (sort: TableSort) => void
  /** Draws the totals row with this title, such as "Total". */
  totalTitle?: string
  /** What the body shows without rows, usually an `EmptyState`. */
  empty?: ReactNode
  /**
   * One row across all columns, after the last row and before the totals, also while there are no rows. It is for what
   * adds a row: an `AddRow`, or the fields of the new row. It never changes the widths of the columns.
   */
  lastRow?: ReactNode
  /** Keeps the titles in view while the page scrolls. */
  sticky?: boolean
}

/** Lifts the buttons and links of a cell above the stretched press target of their row. Their own classes still win. */
const ABOVE_ROW = '[:where(&_a,&_button)]:relative [:where(&_a,&_button)]:z-10'

/** Stretches the press target of the first cell over the whole row. */
const ROW_TARGET = 'block w-full min-w-0 text-left after:absolute after:inset-0'

/**
 * Returns the classes every cell of a column shares, in the head, the body and the totals.
 */
function cellClass<Row>(column: Column<Row>, isFirst: boolean): string {
  return cx(!isFirst && 'pl-4', column.align === 'right' ? 'text-right' : 'text-left', column.hidesWhenNarrow && 'max-lg:hidden')
}

/**
 * Lets a column of text get narrower than its longest line, so that a long name is cut short or wrapped and the
 * figures beside it keep their room. Figures must never be cut, so a right-hand column is left as it is.
 */
function TextCell({ isFirst, hasWidth, children }: { isFirst: boolean; hasWidth: boolean; children: ReactNode }) {
  return (
    // A column with a width of its own, as for a dot or a checkbox, can be narrower than words need.
    <div className={cx('grid grid-cols-[minmax(0,1fr)]', !hasWidth && (isFirst ? 'min-w-[120px]' : 'min-w-24'))}>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

/**
 * Rows that share columns, for lists where people compare numbers down the page. For a list of things to open,
 * use `ListRow`.
 */
export function DataTable<Row>({ label, columns, rows, rowKey, rowLabel, rowTo, onRowPress, sort, onSort, totalTitle, empty, lastRow, sticky = true }: DataTableProps<Row>) {
  const box = useRef<HTMLDivElement>(null)
  const table = useRef<HTMLTableElement>(null)
  const [isTooWide, setIsTooWide] = useState(false)
  const hasRows = rows.length > 0
  const hasTotals = hasRows && totalTitle !== undefined
  const hasLastRow = Boolean(lastRow)
  const isPressable = Boolean(rowTo || onRowPress)

  // A box that can scroll sideways also catches the titles that should stick to the page, so it scrolls only when it must.
  useLayoutEffect(() => {
    /** Compares the table with the room it has. */
    function measure() {
      if (box.current && table.current) setIsTooWide(table.current.offsetWidth > box.current.clientWidth)
    }
    measure()
    if (typeof ResizeObserver === 'undefined' || !box.current || !table.current) return
    const observer = new ResizeObserver(measure)
    observer.observe(box.current)
    observer.observe(table.current)
    return () => observer.disconnect()
  }, [])

  /** Asks for another sorting: a new column starts upward, and the sorted one turns around. */
  function press(column: Column<Row>) {
    onSort?.({ id: column.id, direction: sort?.id === column.id && sort.direction === 'asc' ? 'desc' : 'asc' })
  }

  /** Draws the first cell of a row, inside the link or the button that opens the row. */
  function firstCell(row: Row, column: Column<Row>): ReactNode {
    const content = column.cell(row)
    const words = typeof content === 'string' ? <span className="t-name block truncate text-ink">{content}</span> : content
    if (rowTo) {
      return (
        <Link to={rowTo(row)} aria-label={rowLabel?.(row)} className={ROW_TARGET}>
          {words}
        </Link>
      )
    }
    if (onRowPress) {
      return (
        <button type="button" aria-label={rowLabel?.(row)} onClick={() => onRowPress(row)} className={ROW_TARGET}>
          {words}
        </button>
      )
    }
    return words
  }

  return (
    // The box keeps the layers of the table to itself, so that its sticky titles never cover the keys of the screen.
    <div ref={box} className={cx('relative isolate w-full', isTooWide && 'overflow-x-auto')}>
      <table ref={table} aria-label={label} className="w-full border-separate border-spacing-0">
        <thead>
          <tr>
            {columns.map((column, index) => {
              const isSorted = sort?.id === column.id
              const isRight = column.align === 'right'
              const Arrow = sort?.direction === 'desc' ? ChevronUp : ChevronDown
              return (
                <th
                  key={column.id}
                  scope="col"
                  aria-sort={isSorted ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}
                  style={{ width: column.width }}
                  className={cx(
                    't-label h-11 border-b-[1.5px] border-rule2 bg-paper p-0 align-bottom whitespace-nowrap',
                    isSorted ? 'text-ink' : 'text-ink2',
                    sticky && 'sticky top-0 z-20',
                    cellClass(column, index === 0),
                  )}
                >
                  {column.hidesTitle ? (
                    <span className="sr-only">{column.title}</span>
                  ) : column.sortable ? (
                    <button
                      type="button"
                      onClick={() => press(column)}
                      // The arrow of a right-hand column stands before the title, so that the title stays above its figures.
                      className={cx('inline-flex min-h-11 items-end gap-1.5 pb-[9px] hover:text-ink', isRight && 'flex-row-reverse')}
                    >
                      {column.title}
                      {isSorted && <Arrow size={14} strokeWidth={2.5} className="mb-[3px] shrink-0" aria-hidden="true" />}
                    </button>
                  ) : (
                    <span className="block pb-[9px]">{column.title}</span>
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, at) => (
            <tr key={rowKey(row)} className={cx('relative', isPressable && 'transition-colors hover:bg-rule/60 active:bg-rule')}>
              {columns.map((column, index) => {
                const isFirst = index === 0
                const isRight = column.align === 'right'
                const content = isFirst ? firstCell(row, column) : column.cell(row)
                return (
                  <td
                    key={column.id}
                    className={cx(
                      'h-[58px] border-rule py-[9px] text-ink',
                      // The totals row opens with a firm line, which takes the place of the line under the row before it.
                      !(hasTotals && !hasLastRow && at === rows.length - 1) && 'border-b',
                      isRight ? 't-money whitespace-nowrap' : 't-body',
                      cellClass(column, isFirst),
                      isPressable && !isFirst && ABOVE_ROW,
                    )}
                  >
                    {isRight ? content : <TextCell isFirst={isFirst} hasWidth={column.width !== undefined}>{content}</TextCell>}
                  </td>
                )
              })}
            </tr>
          ))}
          {!hasRows && empty !== undefined && (
            <tr>
              <td colSpan={columns.length} className="border-b border-rule">
                {empty}
              </td>
            </tr>
          )}
          {hasLastRow && (
            <tr>
              <td colSpan={columns.length} className={cx('border-rule text-ink', !hasTotals && 'border-b')}>
                {/* Without a width of its own it takes what the columns give it, so they stay where they are when it changes. */}
                <div className="w-0 min-w-full">{lastRow}</div>
              </td>
            </tr>
          )}
        </tbody>
        {hasTotals && (
          <tfoot>
            <tr>
              {columns.map((column, index) => {
                const className = cx('h-[54px] border-t-[1.5px] border-b border-t-rule2 border-b-rule py-[9px] text-ink', cellClass(column, index === 0))
                if (index === 0) {
                  return (
                    <th key={column.id} scope="row" className={cx('t-name', className)}>
                      {totalTitle}
                    </th>
                  )
                }
                const isPlain = typeof column.total === 'string' || typeof column.total === 'number'
                return (
                  <td key={column.id} className={cx(column.align === 'right' ? 't-money whitespace-nowrap' : 't-body', className)}>
                    {isPlain ? <span className="t-money-big">{column.total}</span> : column.total}
                  </td>
                )
              })}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}
