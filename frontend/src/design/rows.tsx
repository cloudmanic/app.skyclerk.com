//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { ReactNode } from 'react'
import { ChevronRight, Paperclip, Text as TextIcon } from 'lucide-react'
import { Link, type To } from 'react-router'
import { cx } from '../lib/cx'
import { isToday, toDayString } from '../lib/dates'
import { Avatar, flowClass, LabelChip, MoneyText, type MoneyFlow } from './marks'
import { HandNote, Looped, Marked } from './pen'

/** The classes that make a row answer to the pointer and the keyboard. */
export const ROW_PRESS = 'block text-left transition-colors hover:bg-rule/60 active:bg-rule -mx-2 px-2 w-[calc(100%+1rem)]'

interface ListRowProps {
  title: ReactNode
  subtitle?: ReactNode
  leading?: ReactNode
  trailing?: ReactNode
  className?: string
}

/**
 * The plain row of a list: something in front, a name with a quiet second line, something at the end.
 */
export function ListRow({ title, subtitle, leading, trailing, className }: ListRowProps) {
  return (
    <div className={cx('flex min-h-[58px] items-center gap-[11px] py-[9px]', className)}>
      {leading}
      <div className="min-w-0 flex-1">
        <p className="t-name truncate text-ink">{title}</p>
        {subtitle && <p className="t-meta mt-1 line-clamp-2 text-ink2">{subtitle}</p>}
      </div>
      {trailing}
    </div>
  )
}

interface NavRowProps {
  title: string
  subtitle?: string
  icon?: ReactNode
  /** A quiet word before the chevron, such as the current plan. */
  value?: string
  to?: To
  onClick?: () => void
  /** Draws the title in red, for a row that signs out or destroys. */
  danger?: boolean
  /**
   * Turns a row with `onClick` off, when there is nothing left for it to do. The subtitle says why. The row can still
   * have the keyboard, so that one that is switched off by its own press does not lose it.
   */
  disabled?: boolean
}

/**
 * A row that leads somewhere: an icon, a title, and a chevron at the end.
 */
export function NavRow({ title, subtitle, icon, value, to, onClick, danger, disabled }: NavRowProps) {
  const body = (
    <span className={cx('flex items-center gap-3 py-2', subtitle ? 'min-h-[58px]' : 'min-h-12')}>
      {icon && <span className="flex size-[26px] shrink-0 items-center justify-center text-ink">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className={cx('t-body-strong block truncate', danger ? 'text-out' : 'text-ink')}>{title}</span>
        {subtitle && <span className="t-meta mt-1 line-clamp-2 block text-ink2">{subtitle}</span>}
      </span>
      {value && <span className="t-label truncate text-ink2">{value}</span>}
      {!disabled && <ChevronRight size={15} strokeWidth={2.5} className="shrink-0 text-ink2" aria-hidden="true" />}
    </span>
  )
  if (to !== undefined) {
    return (
      <Link to={to} className={ROW_PRESS} onClick={onClick}>
        {body}
      </Link>
    )
  }
  return (
    <button type="button" className={cx(ROW_PRESS, disabled && 'cursor-default !bg-transparent opacity-60')} onClick={disabled ? undefined : onClick} aria-disabled={disabled || undefined}>
      {body}
    </button>
  )
}

interface InfoRowProps {
  label: string
  /** The value. Leave it out to show the placeholder. */
  children?: ReactNode
  placeholder?: string
}

/**
 * One fact of a detail screen: its italic label in front, the value after it.
 */
export function InfoRow({ label, children, placeholder = 'None' }: InfoRowProps) {
  const isEmpty = children === undefined || children === null || children === ''
  return (
    <div className="flex min-h-12 items-baseline gap-3 py-2">
      <dt className="t-label w-[84px] shrink-0 text-ink2">{label}</dt>
      <dd className={cx('min-w-0 flex-1', isEmpty ? 't-label text-ink2' : 't-field text-ink')}>{isEmpty ? placeholder : children}</dd>
    </div>
  )
}

interface DayMarkProps {
  date: Date
}

/**
 * The day of the month at the front of a ledger row, with the weekday under it. Today is circled in pen.
 */
export function DayMark({ date }: DayMarkProps) {
  const today = isToday(date)
  return (
    <time dateTime={toDayString(date)} className="flex w-[42px] shrink-0 flex-col items-center gap-[3px] whitespace-nowrap">
      <Looped on={today} outset={4} className="t-day text-ink">
        {date.getDate()}
      </Looped>
      {today ? (
        <HandNote small turn={-5} className="-mt-[3px]">
          today
        </HandNote>
      ) : (
        <span className="t-weekday text-ink2">{date.toLocaleDateString('en-US', { weekday: 'short' })}</span>
      )}
    </time>
  )
}

interface LedgerRowProps {
  name: string
  avatarUrl?: string | null
  amount: number
  date?: Date
  /** The quiet word under the name, usually the category. */
  meta: string
  labels?: string[]
  attachments?: number
  /** Marks the row whose entry is open beside the list. */
  open?: boolean
  /** Something in front of the row, such as a checkbox while rows are being selected. */
  leading?: ReactNode
}

/**
 * One line of the ledger: the day, who, what for, the labels and the amount.
 */
export function LedgerRow({ name, avatarUrl, amount, date, meta, labels = [], attachments = 0, open, leading }: LedgerRowProps) {
  return (
    <div className="flex min-h-[66px] items-center gap-2.5 py-[9px]">
      {leading}
      {date && <DayMark date={date} />}
      <Avatar name={name} url={avatarUrl} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <p className={cx('t-name min-w-0 flex-1 truncate', open ? 'text-on-sun' : 'text-ink')}>
            <Marked on={Boolean(open)} outset={5}>
              {name}
            </Marked>
          </p>
          <MoneyText amount={amount} />
        </div>
        <div className="mt-[5px] flex min-h-[18px] items-center gap-[9px] overflow-hidden">
          <span className="t-meta shrink-0 text-ink2">{meta}</span>
          <span className="flex min-w-0 flex-1 flex-wrap gap-2 overflow-hidden" style={{ maxHeight: 22 }}>
            {labels.map((label) => (
              <LabelChip key={label}>{label}</LabelChip>
            ))}
          </span>
          {attachments > 0 && (
            <span className="t-chip flex shrink-0 items-center gap-0.5 text-ink2" aria-label={`${attachments} attached`}>
              <Paperclip size={13} strokeWidth={2.2} aria-hidden="true" />
              {attachments}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

/** One figure of a totals strip. */
export interface TotalItem {
  label: string
  amount?: number
  /** Plain text in place of an amount, such as a count of entries. */
  text?: string
  /** Colours the amount or the text green or red whatever its sign. */
  flow?: MoneyFlow
  /** Colours the amount by its own sign. */
  bySign?: boolean
}

interface TotalsStripProps {
  items: TotalItem[]
  className?: string
}

/**
 * The totals under a headline: each figure with the italic words that say what it is.
 */
export function TotalsStrip({ items, className }: TotalsStripProps) {
  return (
    <dl className={cx('flex flex-wrap gap-x-6 gap-y-3', className)}>
      {items.map((item) => (
        <div key={item.label} className="flex flex-col-reverse gap-[5px]">
          <dt className="t-label text-ink">{item.label}</dt>
          <dd className={cx('t-money-big', (item.text !== undefined && flowClass(item.flow)) || 'text-ink')}>
            {item.text ?? <MoneyText amount={item.amount ?? 0} sign="negative" tone={item.flow ?? (item.bySign ? 'ledger' : 'inherit')} className="!text-[21px] ![font:inherit]" />}
          </dd>
        </div>
      ))}
    </dl>
  )
}

interface ReceiptThumbProps {
  /** `reading` while a receipt is being read, `unreadable` when it could not be filed. */
  mode?: 'plain' | 'reading' | 'unreadable'
  /** The server's small picture of the receipt, when it has one. */
  url?: string | null
  /** Runs when the picture does not load, so the caller can fall back to a mode. */
  onError?: () => void
}

/**
 * The small picture in front of a receipt row.
 */
export function ReceiptThumb({ mode = 'plain', url, onError }: ReceiptThumbProps) {
  const base = 'm-0.5 flex size-[34px] shrink-0 items-center justify-center overflow-hidden rounded-[9px]'
  if (url) return <img src={url} alt="" loading="lazy" onError={onError} className={cx(base, 'border border-rule2/50 bg-sheet object-cover')} />
  if (mode === 'reading') return <span aria-hidden="true" className={cx(base, 'border-[1.5px] border-dashed border-dashed')} />
  if (mode === 'unreadable') return <span aria-hidden="true" className={cx(base, 'bg-ink/75')} />
  return (
    <span aria-hidden="true" className={cx(base, 'border border-rule2/50 bg-sheet text-ink2')}>
      <TextIcon size={15} strokeWidth={2.4} />
    </span>
  )
}
