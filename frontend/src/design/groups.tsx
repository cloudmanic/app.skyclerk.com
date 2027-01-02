//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { Children, useId, type ReactNode, type RefAttributes } from 'react'
import { ChevronDown } from 'lucide-react'
import { cx } from '../lib/cx'
import { AddDot, Marked } from './pen'
import { ListRow, ROW_PRESS } from './rows'

interface SectionLabelProps {
  children: ReactNode
  /** Something at the end of the heading's line, such as a link or a year. */
  trailing?: ReactNode
  className?: string
}

/**
 * The heading above a section, such as "Where it went".
 */
export function SectionLabel({ children, trailing, className }: SectionLabelProps) {
  return (
    <div className={cx('flex min-h-10 items-end justify-between gap-3', className)}>
      <h2 className="t-card-title text-ink">{children}</h2>
      {trailing}
    </div>
  )
}

interface RowGroupProps {
  title?: string
  /** A quiet word after the title, such as the year after a month. */
  detail?: string
  /** The group that matters now gets its heading marked with the highlighter. */
  current?: boolean
  trailing?: ReactNode
  children: ReactNode
  className?: string
}

/**
 * Rows under an optional heading. A firm rule opens the list and thin rules part the rows.
 */
export function RowGroup({ title, detail, current, trailing, children, className }: RowGroupProps) {
  return (
    <section className={cx('w-full', className)}>
      {title && (
        <header className="flex min-h-10 items-end gap-2 pb-[9px]">
          <h2 className={cx('t-card-title min-w-0', current ? 'text-on-sun' : 'text-ink')}>
            <Marked on={Boolean(current)}>{title}</Marked>
          </h2>
          {detail && <span className="t-label truncate text-ink2">{detail}</span>}
          <span className="flex-1" />
          {trailing}
        </header>
      )}
      <div className="border-t-[1.5px] border-rule2">
        {Children.toArray(children).map((row, index) => (
          <div key={index} className="border-b border-rule">
            {row}
          </div>
        ))}
      </div>
    </section>
  )
}

interface RuledStackProps {
  children: ReactNode
  className?: string
}

/**
 * Fields or facts under each other, each closed by a thin rule. Use it for a form or for the facts of a detail screen.
 */
export function RuledStack({ children, className }: RuledStackProps) {
  return (
    <div className={cx('w-full', className)}>
      {Children.toArray(children).map((row, index) => (
        <div key={index} className="border-b border-rule">
          {row}
        </div>
      ))}
    </div>
  )
}

interface FormSectionProps {
  /** Leave it out where the headline of the screen already says what the fields are. */
  title?: string
  hint?: ReactNode
  children: ReactNode
}

/**
 * Lines of a paper form under a serif heading, with an optional hint below them. The heading is as high as
 * the heading of a `RowGroup`, so the two line up side by side.
 */
export function FormSection({ title, hint, children }: FormSectionProps) {
  return (
    <section className="w-full">
      {title && <SectionLabel className="pb-[9px]">{title}</SectionLabel>}
      <RuledStack className={title ? 'border-t-[1.5px] border-rule2' : undefined}>{children}</RuledStack>
      {hint && <p className="t-small mt-3 max-w-prose text-ink2">{hint}</p>}
    </section>
  )
}

interface AddRowProps extends RefAttributes<HTMLButtonElement> {
  title: string
  onClick: () => void
  testId?: string
}

/**
 * The last row of a group: the yellow dot that means Add everywhere, and what it adds.
 */
export function AddRow({ title, onClick, testId, ref }: AddRowProps) {
  return (
    <button ref={ref} type="button" className={ROW_PRESS} onClick={onClick} data-testid={testId}>
      <ListRow title={title} leading={<AddDot size={30} />} />
    </button>
  )
}

interface DisclosureProps {
  title: string
  /** A quiet word before the chevron, such as a count. */
  detail?: string
  open: boolean
  onToggle: () => void
  /** The rows it opens. A thin rule parts them, as in the group around it. */
  children: ReactNode
}

/**
 * A row in pen that opens more rows under it, for what most people do not need. Put it in a `RowGroup`, a
 * `FormSection` or a `RuledStack`, which draws the line that closes it.
 */
export function Disclosure({ title, detail, open, onToggle, children }: DisclosureProps) {
  const id = useId()
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={open ? id : undefined} onClick={onToggle} className={ROW_PRESS}>
        <span className="flex min-h-[50px] items-center gap-3 py-2">
          <span className="t-body-strong min-w-0 flex-1 truncate text-pen">{title}</span>
          {detail && <span className="t-meta shrink-0 text-ink2">{detail}</span>}
          <ChevronDown size={16} strokeWidth={2.5} className={cx('shrink-0 text-ink2 transition-transform duration-100', open && 'rotate-180')} aria-hidden="true" />
        </span>
      </button>
      {open && (
        <div id={id}>
          {Children.toArray(children).map((row, index) => (
            <div key={index} className="border-t border-rule">
              {row}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

interface SlipProps {
  children: ReactNode
  /** The small italic word at the top, such as "Note". */
  label?: string
  className?: string
}

/**
 * A paper slip for a note, a hint or something that needs a second look: warm paper with a strip down its left side.
 */
export function Slip({ children, label, className }: SlipProps) {
  return (
    <div className={cx('w-full border-l-[3px] border-note-edge bg-note px-3.5 py-3 text-ink', className)}>
      {label && <p className="t-label-sm mb-1 text-ink2">{label}</p>}
      {children}
    </div>
  )
}

interface ColumnsProps {
  children: ReactNode
  className?: string
}

/**
 * Stacks its children on a phone and sets them side by side on anything wider.
 */
export function Columns({ children, className }: ColumnsProps) {
  return <div className={cx('grid grid-cols-1 gap-x-10 gap-y-[26px] md:grid-cols-2 md:items-start', className)}>{children}</div>
}
