//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useRef, type KeyboardEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Link } from 'react-router'
import { cx } from '../lib/cx'
import { addDaysToDay, endOfWeek, formatDaySpan, formatDayTitle, parseDay, startOfWeek, toDayString } from '../lib/dates'
import { formatDuration } from '../lib/duration'
import { IconButton, TextButton } from './buttons'
import { Looped, Marked } from './pen'

/** Reads a day such as "2027-01-01". Text that is no day gives a date that prints as "Invalid Date", and no crash. */
function dateOf(day: string): Date {
  return parseDay(day) ?? new Date(Number.NaN)
}

export interface DayStepperProps {
  /** The day on screen, as "2027-01-01". Any day of a week stands for that week. */
  day: string
  /** The day it is now. The part has no clock of its own, so it can never disagree with the rest of the screen. */
  today: string
  onChange: (day: string) => void
  step?: 'day' | 'week'
  /** The day a week starts on, for the title of a week. */
  weekStart?: 'monday' | 'sunday'
}

/**
 * Moves a page from day to day or from week to week, and names the one it is on. "Today" is there only when it leads
 * somewhere.
 */
export function DayStepper({ day, today, onChange, step = 'day', weekStart = 'monday' }: DayStepperProps) {
  const back = useRef<HTMLButtonElement>(null)
  const isWeek = step === 'week'
  const date = dateOf(day)
  const now = dateOf(today)
  const isNow = isWeek ? toDayString(startOfWeek(date, weekStart)) === toDayString(startOfWeek(now, weekStart)) : day === today
  const title = isWeek ? formatDaySpan(startOfWeek(date, weekStart), endOfWeek(date, weekStart), now) : formatDayTitle(date, now)

  /** Goes to today. The button is gone after that, so the keyboard moves to the one beside it. */
  function goToToday() {
    back.current?.focus()
    onChange(today)
  }

  return (
    <div className="flex w-full min-w-0 items-center gap-2.5">
      <IconButton ref={back} size="small" label={isWeek ? 'Previous week' : 'Previous day'} icon={<ChevronLeft size={16} strokeWidth={2.6} />} onClick={() => onChange(addDaysToDay(day, isWeek ? -7 : -1))} className="shrink-0" />
      <IconButton size="small" label={isWeek ? 'Next week' : 'Next day'} icon={<ChevronRight size={16} strokeWidth={2.6} />} onClick={() => onChange(addDaysToDay(day, isWeek ? 7 : 1))} className="shrink-0" />
      <h2 aria-live="polite" className="t-card-title relative ml-1.5 min-w-0 flex-1 text-ink">
        {isWeek ? (
          title
        ) : (
          <>
            {/* A phone has no room for the whole name of the day. Screen readers always get it. */}
            <span className="max-md:sr-only">{title}</span>
            <span aria-hidden="true" className="md:hidden">
              {formatDayTitle(date, now, 'short')}
            </span>
          </>
        )}
      </h2>
      {!isNow && (
        <TextButton onClick={goToToday} className="shrink-0">
          Today
        </TextButton>
      )}
    </div>
  )
}

export interface WeekStripProps {
  /** The seven days in order, each with its time in seconds. */
  days: { day: string; seconds: number }[]
  /** The day that is open. Its total is marked. */
  selected?: string
  /** The day it is now, which is circled. */
  today: string
  /** How the business writes time. */
  format: 'hhmm' | 'decimal'
  /** Makes each day a button. */
  onSelect?: (day: string) => void
  /** Makes each day a link. Do not pass it together with `onSelect`. */
  hrefFor?: (day: string) => string
}

/** The classes that make a day answer to the pointer. */
const DAY_PRESS = 'transition-colors hover:bg-rule/60 active:bg-rule'

/**
 * A week at a glance: each day with its time, and the time of the week at the end. Left and Right move between the
 * days that can be opened.
 */
export function WeekStrip({ days, selected, today, format, onSelect, hrefFor }: WeekStripProps) {
  const sum = days.reduce((total, day) => total + day.seconds, 0)
  const nothing = formatDuration(0, format)

  /** Moves the keyboard to the day before or after. With another key held down, the browser keeps its own meaning. */
  function move(event: KeyboardEvent<HTMLUListElement>) {
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (!step || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const targets = [...event.currentTarget.querySelectorAll<HTMLElement>('a, button')]
    const at = targets.indexOf(document.activeElement as HTMLElement)
    if (at < 0) return
    event.preventDefault()
    targets[at + step]?.focus()
  }

  return (
    <div className="flex w-full flex-col md:flex-row">
      <ul className="grid min-w-0 flex-1 grid-cols-7" onKeyDown={move}>
        {days.map(({ day, seconds }) => {
          const date = dateOf(day)
          const isToday = day === today
          const isSelected = day === selected
          const time = formatDuration(seconds, format)
          const name = [date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }), time, isSelected && 'selected', isToday && 'today'].filter(Boolean).join(', ')
          const look = cx('relative flex w-full flex-col items-center gap-[9px] py-3.5', (hrefFor || onSelect) && DAY_PRESS)
          const body = (
            <>
              <span className="sr-only">{name}</span>
              <span aria-hidden="true" className="t-weekday text-ink2">
                <span className="md:hidden">{date.toLocaleDateString('en-US', { weekday: 'narrow' })}</span>
                <span className="max-md:hidden">{date.toLocaleDateString('en-US', { weekday: 'short' })}</span>
              </span>
              <span aria-hidden="true">
                <Looped on={isToday} className="t-day h-[30px] px-[9px] text-ink">
                  {date.getDate()}
                </Looped>
              </span>
              <span aria-hidden="true" className={cx('t-money-sm', isSelected ? 'text-on-sun' : time === nothing ? 'text-ink2' : 'text-ink')}>
                <Marked on={isSelected} outset={6}>
                  {time}
                </Marked>
              </span>
            </>
          )
          const current = isToday ? ('date' as const) : undefined
          return (
            <li key={day} className="min-w-0">
              {hrefFor ? (
                <Link to={hrefFor(day)} aria-current={current} className={look}>
                  {body}
                </Link>
              ) : onSelect ? (
                <button type="button" onClick={() => onSelect(day)} aria-current={current} className={look}>
                  {body}
                </button>
              ) : (
                <div aria-current={current} className={look}>
                  {body}
                </div>
              )}
            </li>
          )
        })}
      </ul>
      <p className="flex shrink-0 items-baseline justify-between pb-3.5 md:w-[110px] md:flex-col md:items-end md:justify-start md:gap-2 md:pt-3">
        <span className="t-label text-ink2">Week</span>{' '}
        <span className="t-money-big text-ink">{formatDuration(sum, format)}</span>
      </p>
    </div>
  )
}
