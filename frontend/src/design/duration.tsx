//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useId, useState } from 'react'
import { cx } from '../lib/cx'
import { formatDuration, readDuration } from '../lib/duration'
import { FieldRow, INPUT_CLASS } from './fields'
import { BLANK, TypedRow, useTypedText, type Reading } from './numbers'

/** The seconds of a whole day, which is the most one entry of time can have. */
const DAY = 86_400

export interface DurationFieldProps {
  label?: string
  /** Seconds. Null is blank. */
  value: number | null
  onChange: (seconds: number | null) => void
  /** Hears what is wrong with the typed text when the field is left, and null when it is right again. */
  onProblem?: (problem: string | null) => void
  /** How the business writes time. */
  format: 'hhmm' | 'decimal'
  /** The most seconds the field takes: a day, unless it holds something longer, such as a budget. */
  max?: number
  /** What to say about more than that, in place of the field's own words. */
  tooMuch?: string
  /** What to say about text that is no time, with examples that fit what the field holds. */
  unreadable?: string
  /** What an empty field shows. It is zero in the format of the business unless told otherwise. */
  placeholder?: string
  /** Quiet words at the end of the row, such as "a month". */
  suffix?: string
  /** What the screen found wrong. It is shown before what the field itself finds. */
  problem?: string | null
  hint?: string
  disabled?: boolean
  /**
   * Leaves out the label's row, for a cell of a grid. The label then names the field for screen readers only. What is
   * wrong is told to `onProblem` and to screen readers, and the cell turns red: the words need more room than it has.
   * Escape drops what was typed, and the grid can then put back the time it saved.
   *
   * `table` is for a table in a form. The field then looks and works like a `MoneyField` beside it: its digits stand at
   * the right above a dashed line, and what is wrong stands under it.
   */
  bare?: boolean | 'table'
}

/**
 * A time that is typed the way people say it: "1:30", "1.5", "90m" or "1h 30m". While it is typed, the end of the
 * row shows how it was read, so that nobody has to know the rules.
 */
export function DurationField(props: DurationFieldProps) {
  const { label = 'Time', format, max = DAY, tooMuch, unreadable = 'Type a time such as 1:30, 1.5 or 90m.', placeholder = formatDuration(0, format), bare } = props

  /** Reads a typed time and holds it against the limit. */
  function read(text: string): Reading {
    if (!text.trim()) return BLANK
    const seconds = readDuration(text)
    if (seconds === null) return { value: null, problem: unreadable }
    if (seconds > max) return { value: null, problem: tooMuch ?? (max === DAY ? 'A day has 24 hours.' : `The most is ${formatDuration(max, format)}.`) }
    return { value: seconds, problem: null }
  }

  if (bare === 'table') {
    const { value, onChange, onProblem, problem, hint, suffix, disabled } = props
    return <TypedRow bare inputMode="text" {...{ label, value, onChange, onProblem, problem, hint, suffix, placeholder, disabled, read }} write={(seconds) => formatDuration(seconds, format)} />
  }
  return <TimeBox {...props} {...{ label, placeholder, bare, read }} />
}

interface TimeBoxProps extends DurationFieldProps {
  bare?: boolean
  read: (text: string) => Reading
}

/**
 * The field in a row of a form or in a cell of a grid, with how the text was read beside or under it.
 */
function TimeBox({ label = 'Time', value, onChange, onProblem, format, placeholder, suffix, problem, hint, disabled, bare, read }: TimeBoxProps) {
  const id = useId()
  const [hasFocus, setHasFocus] = useState(false)

  const { text, found, type, leave, drop, check } = useTypedText({ value, onChange, onProblem, read, write: (seconds) => formatDuration(seconds, format) })
  const shown = problem || found
  const note = shown || hint
  const seconds = hasFocus ? read(text).value : null
  const reading = seconds === null ? '' : formatDuration(seconds, format)
  // The region is always there, because a screen reader only speaks what changes in a region it already knows. Under a cell it is small, to fit above the rule of a 66px row.
  const preview = (
    <span aria-live="polite" className={cx('whitespace-nowrap text-ink2', bare ? 't-meta pointer-events-none absolute inset-x-0 top-full z-10 text-center text-[11px] leading-none' : 't-body shrink-0')}>
      {reading && reading !== text.trim() && `= ${reading}`}
    </span>
  )
  const input = (
    <input
      id={id}
      type="text"
      // A number pad has no colon.
      inputMode="text"
      autoComplete="off"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      value={text}
      placeholder={placeholder}
      disabled={disabled}
      aria-label={bare ? label : undefined}
      aria-invalid={shown ? true : undefined}
      aria-describedby={cx(suffix && !bare && `${id}suffix`, note && `${id}note`) || undefined}
      onChange={(event) => type(event.target.value)}
      onFocus={() => setHasFocus(true)}
      onBlur={() => {
        setHasFocus(false)
        leave()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') check()
        if (event.key === 'Escape' && bare) drop()
      }}
      // The outline lies inside the cell, where it leaves room for the preview. It is red only without focus, so that a wrong cell still shows where the keyboard is.
      className={bare ? cx('t-money min-h-11 w-full min-w-0 bg-transparent text-center caret-pen -outline-offset-2', shown ? 'text-out not-focus-visible:outline-2 not-focus-visible:outline-out' : 'text-ink') : cx(INPUT_CLASS, 'flex-1')}
    />
  )

  if (bare) {
    return (
      <div className={cx('relative w-full', disabled && 'opacity-60')}>
        {input}
        {preview}
        {note && (
          <span id={`${id}note`} className="sr-only">
            {note}
          </span>
        )}
      </div>
    )
  }
  return (
    <FieldRow label={label} htmlFor={id} problem={shown} hint={hint} noteId={`${id}note`} className={disabled ? 'opacity-60' : undefined}>
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        {input}
        {preview}
        {suffix && (
          <span id={`${id}suffix`} className="t-body shrink-0 text-ink2">
            {suffix}
          </span>
        )}
      </div>
    </FieldRow>
  )
}
