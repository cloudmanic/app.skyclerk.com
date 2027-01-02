//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useContext, useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { cx } from '../lib/cx'
import { currencySymbol, DEFAULT_MONEY_FORMAT, formatNumber, fromCents, hasCents, MoneyFormatContext, parseAmount, roundTo, toCents, type MoneyFormat } from '../lib/money'
import { FieldRow, INPUT_CLASS, type LabelWidth } from './fields'

interface NumberRowProps {
  label: string
  /** What the screen found wrong. It is shown before what the field itself finds. */
  problem?: string | null
  hint?: string
  /** Quiet words at the end of the row, such as "an hour". */
  suffix?: string
  placeholder?: string
  disabled?: boolean
  labelWidth?: LabelWidth
}

export interface MoneyFieldProps extends NumberRowProps {
  /** Whole cents. Null is blank. */
  value: number | null
  onChange: (cents: number | null) => void
  /** Hears what is wrong with the typed text when the field is left, and null when it is right again. */
  onProblem?: (problem: string | null) => void
  allowsNegative?: boolean
  /**
   * Leaves the label row out, for a cell of a table. The label then names the field for screen readers, the digits
   * stand at the right like the other figures of the table, and a dashed line shows that they can be typed over. The
   * field takes the width it is given.
   */
  bare?: boolean
}

export interface PercentFieldProps extends NumberRowProps {
  /** 8.25 means 8.25%. Null is blank. */
  value: number | null
  onChange: (percent: number | null) => void
  /** Hears what is wrong with the typed text when the field is left, and null when it is right again. */
  onProblem?: (problem: string | null) => void
  decimals?: number
  max?: number
}

export interface NumberFieldProps extends NumberRowProps {
  /** Null is blank. */
  value: number | null
  onChange: (value: number | null) => void
  /** Hears what is wrong with the typed text when the field is left, and null when it is right again. */
  onProblem?: (problem: string | null) => void
  decimals?: number
  min?: number
  max?: number
  /** Leaves out the marks between thousands, for a number that is a name and not an amount, such as that of an invoice. */
  plain?: boolean
}

const BELOW_ZERO = 'This cannot be less than zero.'

/** What a typed text stands for. A text with a problem has no value. */
export interface Reading {
  value: number | null
  problem: string | null
}

/** What blank text stands for. */
export const BLANK: Reading = { value: null, problem: null }

/**
 * Reads typed or pasted text as a number, by the rules of `parseAmount`. Currency signs, percent signs, spaces and
 * the unseen marks that Arabic puts before a minus are dropped. Any other letter makes it unreadable: "1.5k" must not quietly become 1.5. Returns null
 * for a blank text and NaN for one that is not a number.
 */
function readNumber(text: string, format: MoneyFormat): number | null {
  if (!text.trim()) return null
  const digits = text
    // Letters can be part of a sign, as in "US$". Without a sign only the letters of this business's own currency are dropped.
    .replace(/\p{L}{0,2}\p{Sc}/gu, '')
    .replaceAll(currencySymbol(format), '')
    .replaceAll(format.currency || DEFAULT_MONEY_FORMAT.currency, '')
    .replace(/[\s%\p{Cf}]/gu, '')
  const found = /^([-\u2212\u2013+]?)([\d.,'\u2019]+)$/.exec(digits)
  if (!found) return Number.NaN
  const size = parseAmount(found[2], format.locale)
  return found[1] && found[1] !== '+' ? -size : size
}

interface TypedTextOptions {
  value: number | null
  onChange: (value: number | null) => void
  onProblem?: (problem: string | null) => void
  read: (text: string) => Reading
  write: (value: number) => string
}

/**
 * Keeps what was typed as text and reports the number it stands for, so that a half-typed "12." is never rewritten
 * under the cursor. At all other times the text is the value, in the format of the business. Every field that turns
 * text into a number is built on it.
 */
export function useTypedText({ value, onChange, onProblem, read, write }: TypedTextOptions) {
  const written = value === null ? '' : write(value)
  const [typed, setTyped] = useState<string | null>(null)
  const [found, setFound] = useState<string | null>(null)
  const [seen, setSeen] = useState(value)
  const [reported, setReported] = useState(value)
  const text = typed ?? written

  // A value that comes back after typing is the one just reported, and the typed text stays. Any other value is new.
  if (!Object.is(value, seen)) {
    setSeen(value)
    if (value !== reported) {
      setReported(value)
      setTyped(null)
      setFound(null)
    }
  }

  const told = useRef<string | null>(null)
  /** Tells the screen what is wrong, or that it is right again, once for each change. */
  function tell(next: string | null) {
    if (told.current === next) return
    told.current = next
    onProblem?.(next)
  }

  // A new value from outside takes the problem away during the render, which is no moment to change the screen.
  const tellLater = useEffectEvent(tell)
  useEffect(() => tellLater(found), [found])

  /** Keeps what is wrong with the text. The screen hears it at once, because the same key or press can send the form. */
  function find(problem: string | null) {
    setFound(problem)
    tell(problem)
  }

  return {
    text,
    /** What is wrong with the text, once the field was left. */
    found,
    /** Keeps the text and reports its number. A problem goes as soon as it is solved, but a new one waits until the field is left. */
    type(next: string) {
      const reading = read(next)
      setTyped(next)
      setReported(reading.value)
      if (!reading.problem) find(null)
      onChange(reading.value)
    },
    /** Tidies text that can be read, and says what is wrong with text that cannot. */
    leave() {
      const { problem } = read(text)
      find(problem)
      if (!problem) setTyped(null)
    },
    /** Drops what was typed. A screen cannot do this for text that could not be read: its value is null already, and setting null again changes nothing. */
    drop() {
      setTyped(null)
      find(null)
    },
    /** Says what is wrong without leaving. Enter can send a form while the field has the keyboard, and the screen must know of a problem before it does. */
    check() {
      find(read(text).problem)
    },
  }
}

interface TypedRowProps extends NumberRowProps, TypedTextOptions {
  /** Drawn in front of the digits. */
  symbol?: string
  /** True when no decimals can be typed, which gives a phone the plain number keys. */
  isWhole?: boolean
  bare?: boolean
}

/**
 * The row that the three number fields share.
 */
function TypedRow({ label, problem, hint, suffix, placeholder, disabled, labelWidth, value, onChange, onProblem, symbol, isWhole, bare, read, write }: TypedRowProps) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const { text, found, type, leave, check } = useTypedText({ value, onChange, onProblem, read, write })
  const shown = problem || found
  const note = shown || hint
  const described = [suffix && `${id}suffix`, note && `${id}note`].filter(Boolean).join(' ')
  const line = (
    // A press on the sign or the words beside the number is meant for the number.
    <div className={cx('flex min-w-0 flex-1 cursor-text items-center', bare ? 'group relative gap-1.5' : 'gap-2.5')} onClick={() => input.current?.focus()}>
      {symbol && (
        <span aria-hidden="true" className="t-field shrink-0 text-ink">
          {symbol}
        </span>
      )}
      <input
        id={id}
        ref={input}
        type="text"
        inputMode={isWhole ? 'numeric' : 'decimal'}
        autoComplete="off"
        value={text}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(event) => type(event.target.value)}
        onBlur={leave}
        onKeyDown={(event) => {
          if (event.key === 'Enter') check()
        }}
        aria-label={bare ? label : undefined}
        aria-invalid={shown ? true : undefined}
        aria-describedby={described || undefined}
        className={cx(INPUT_CLASS, 'flex-1', bare && '!min-h-11 text-right')}
      />
      {suffix && (
        <span id={`${id}suffix`} className="t-body shrink-0 text-ink2">
          {suffix}
        </span>
      )}
      {bare && <span aria-hidden="true" className={cx('absolute inset-x-0 bottom-1 border-b', shown ? 'border-out' : 'border-dashed border-(--dashed) group-focus-within:border-solid group-focus-within:border-pen')} />}
    </div>
  )
  if (bare) {
    return (
      <div className={cx('w-full min-w-0', disabled && 'opacity-60')}>
        {line}
        {note && (
          // A right-hand cell of a table keeps its figures on one line. Words must wrap, or they would push the table wide.
          <p id={`${id}note`} role={shown ? 'alert' : undefined} className={cx('t-meta pb-[9px] text-right whitespace-normal', shown ? 'text-out' : 'text-ink2')}>
            {note}
          </p>
        )}
      </div>
    )
  }
  return (
    <FieldRow label={label} htmlFor={id} problem={shown} hint={hint} noteId={`${id}note`} labelWidth={labelWidth} className={disabled ? 'opacity-60' : undefined}>
      {line}
    </FieldRow>
  )
}

/**
 * Writes cents with two decimals. A currency without cents gets none, unless that would hide some.
 */
export function writeCents(cents: number, format: MoneyFormat): string {
  const decimals = hasCents(format) || cents % 100 !== 0 ? 2 : 0
  return formatNumber(fromCents(cents), format.locale, decimals, decimals)
}

/**
 * Reads a typed amount as whole cents. Beyond the safe whole numbers the cents would no longer be exact.
 */
export function readCents(text: string, format: MoneyFormat, allowsNegative: boolean = false): Reading {
  const amount = readNumber(text, format)
  if (amount === null) return BLANK
  const cents = toCents(amount)
  if (!Number.isSafeInteger(cents)) return { value: null, problem: `Type an amount, such as ${formatNumber(1200, format.locale, 0, 0)}.` }
  if (!allowsNegative && (amount < 0 || Object.is(amount, -0))) return { value: null, problem: BELOW_ZERO }
  return { value: cents, problem: null }
}

/**
 * An amount of money in an ordinary row of a form, or in a cell of a table when it is `bare`. Money goes in and out
 * as whole cents. Text with more than two decimals is rounded half away from zero.
 */
export function MoneyField({ allowsNegative = false, ...row }: MoneyFieldProps) {
  const format = useContext(MoneyFormatContext)
  return <TypedRow {...row} symbol={currencySymbol(format)} read={(text) => readCents(text, format, allowsNegative)} write={(cents) => writeCents(cents, format)} />
}

/**
 * Writes a percentage without zeros it does not need.
 */
export function writePercent(percent: number, format: MoneyFormat, decimals: number = 2): string {
  return formatNumber(percent, format.locale, 0, decimals)
}

/**
 * Reads a typed percentage. Every problem has the same answer, so there is one message.
 */
export function readPercent(text: string, format: MoneyFormat, decimals: number = 2, max: number = 100): Reading {
  const typed = readNumber(text, format)
  if (typed === null) return BLANK
  const percent = roundTo(typed, decimals)
  if (percent >= 0 && percent <= max) return { value: percent, problem: null }
  return { value: null, problem: `Type a percentage from 0 to ${writePercent(max, format, decimals)}.` }
}

/**
 * A percentage from zero to a limit: 8.25 stands for 8.25%.
 */
export function PercentField({ decimals = 2, max = 100, suffix = '%', ...row }: PercentFieldProps) {
  const format = useContext(MoneyFormatContext)
  return <TypedRow {...row} suffix={suffix} isWhole={decimals === 0} read={(text) => readPercent(text, format, decimals, max)} write={(percent) => writePercent(percent, format, decimals)} />
}

/**
 * A plain number, such as a count of days or hours, with optional limits.
 */
export function NumberField({ decimals = 0, min, max, plain = false, ...row }: NumberFieldProps) {
  const format = useContext(MoneyFormatContext)

  /** Writes a number without zeros it does not need. */
  function write(value: number): string {
    return formatNumber(value, format.locale, 0, decimals)
  }

  /** Says which numbers the field takes. */
  function explain(value: number): string {
    if (min !== undefined && max !== undefined) return `Type a number from ${write(min)} to ${write(max)}.`
    if (Number.isNaN(value)) return 'Type a number.'
    if (min === 0) return BELOW_ZERO
    if (min !== undefined) return `Type a number of ${write(min)} or more.`
    if (max !== undefined) return `Type a number of ${write(max)} or less.`
    return 'Type a number.'
  }

  /** Reads a number and holds it against the limits. */
  function read(text: string): Reading {
    const typed = readNumber(text, format)
    if (typed === null) return BLANK
    const value = roundTo(typed, decimals)
    const fits = Number.isFinite(value) && value >= (min ?? -Infinity) && value <= (max ?? Infinity)
    return fits ? { value, problem: null } : { value: null, problem: explain(value) }
  }

  return <TypedRow {...row} isWhole={decimals === 0} read={read} write={(value) => formatNumber(value, format.locale, 0, decimals, !plain)} />
}
