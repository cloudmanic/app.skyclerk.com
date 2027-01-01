//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useContext, useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { cx } from '../lib/cx'
import { currencySymbol, DEFAULT_MONEY_FORMAT, fromCents, hasCents, MoneyFormatContext, parseAmount, roundTo, toCents, type MoneyFormat } from '../lib/money'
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
}

const BELOW_ZERO = 'This cannot be less than zero.'

/** What a typed text stands for. A text with a problem has no value. */
interface Reading {
  value: number | null
  problem: string | null
}

const BLANK: Reading = { value: null, problem: null }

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

/**
 * Writes a number the way a person in this locale types it, without a currency sign.
 */
function writeNumber(value: number, locale: string, least: number, most: number): string {
  // The field must be able to read what it writes, and it reads only these digits.
  const options: Intl.NumberFormatOptions = { minimumFractionDigits: least, maximumFractionDigits: most, numberingSystem: 'latn' }
  try {
    return new Intl.NumberFormat(locale, options).format(value)
  } catch {
    // A business can have a locale that this browser does not know.
    return new Intl.NumberFormat(DEFAULT_MONEY_FORMAT.locale, options).format(value)
  }
}

interface TypedRowProps extends NumberRowProps {
  value: number | null
  onChange: (value: number | null) => void
  onProblem?: (problem: string | null) => void
  /** Drawn in front of the digits. */
  symbol?: string
  /** True when no decimals can be typed, which gives a phone the plain number keys. */
  isWhole?: boolean
  read: (text: string) => Reading
  write: (value: number) => string
}

/**
 * The row that the three number fields share. It keeps what was typed as text and reports the number it stands
 * for, so that a half-typed "12." is never rewritten under the cursor.
 */
function TypedRow({ label, problem, hint, suffix, placeholder, disabled, labelWidth, value, onChange, onProblem, symbol, isWhole, read, write }: TypedRowProps) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(() => (value === null ? '' : write(value)))
  const [found, setFound] = useState<string | null>(null)
  const [seen, setSeen] = useState(value)
  const [reported, setReported] = useState(value)

  // A value that comes back after typing is the one just reported, and the typed text stays. Any other value is new.
  if (!Object.is(value, seen)) {
    setSeen(value)
    if (value !== reported) {
      setReported(value)
      setText(value === null ? '' : write(value))
      setFound(null)
    }
  }

  const tell = useEffectEvent((next: string | null) => onProblem?.(next))
  const told = useRef<string | null>(null)
  useEffect(() => {
    if (told.current === found) return
    told.current = found
    tell(found)
  }, [found])

  /** Keeps the text and reports its number. A problem goes as soon as it is solved, but a new one waits until the field is left. */
  function type(next: string) {
    const reading = read(next)
    setText(next)
    setReported(reading.value)
    if (!reading.problem) setFound(null)
    onChange(reading.value)
  }

  /** Tidies text that can be read, and says what is wrong with text that cannot. */
  function leave() {
    const reading = read(text)
    setFound(reading.problem)
    if (!reading.problem) setText(reading.value === null ? '' : write(reading.value))
  }

  const shown = problem || found
  const described = [suffix && `${id}suffix`, (shown || hint) && `${id}note`].filter(Boolean).join(' ')
  return (
    <FieldRow label={label} htmlFor={id} problem={shown} hint={hint} noteId={`${id}note`} labelWidth={labelWidth} className={disabled ? 'opacity-60' : undefined}>
      {/* A press on the sign or the words beside the number is meant for the number. */}
      <div className="flex min-w-0 flex-1 cursor-text items-center gap-2.5" onClick={() => input.current?.focus()}>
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
            // Enter can send a form while the field still has the keyboard, and the screen must know of a problem before it does.
            if (event.key === 'Enter') setFound(read(text).problem)
          }}
          aria-invalid={shown ? true : undefined}
          aria-describedby={described || undefined}
          className={cx(INPUT_CLASS, 'flex-1')}
        />
        {suffix && (
          <span id={`${id}suffix`} className="t-body shrink-0 text-ink2">
            {suffix}
          </span>
        )}
      </div>
    </FieldRow>
  )
}

/**
 * An amount of money in an ordinary row of a form. Money goes in and out as whole cents. Text with more than
 * two decimals is rounded half away from zero.
 */
export function MoneyField({ allowsNegative = false, ...row }: MoneyFieldProps) {
  const format = useContext(MoneyFormatContext)

  /** Writes cents with two decimals. A currency without cents gets none, unless that would hide some. */
  function write(cents: number): string {
    const decimals = hasCents(format) || cents % 100 !== 0 ? 2 : 0
    return writeNumber(fromCents(cents), format.locale, decimals, decimals)
  }

  /** Reads an amount. Beyond the safe whole numbers the cents would no longer be exact. */
  function read(text: string): Reading {
    const amount = readNumber(text, format)
    if (amount === null) return BLANK
    const cents = toCents(amount)
    if (!Number.isSafeInteger(cents)) return { value: null, problem: `Type an amount, such as ${writeNumber(1200, format.locale, 0, 0)}.` }
    if (!allowsNegative && (amount < 0 || Object.is(amount, -0))) return { value: null, problem: BELOW_ZERO }
    return { value: cents, problem: null }
  }

  return <TypedRow {...row} symbol={currencySymbol(format)} read={read} write={write} />
}

/**
 * A percentage from zero to a limit: 8.25 stands for 8.25%.
 */
export function PercentField({ decimals = 2, max = 100, suffix = '%', ...row }: PercentFieldProps) {
  const format = useContext(MoneyFormatContext)

  /** Writes a percentage without zeros it does not need. */
  function write(percent: number): string {
    return writeNumber(percent, format.locale, 0, decimals)
  }

  /** Reads a percentage. Every problem has the same answer, so there is one message. */
  function read(text: string): Reading {
    const typed = readNumber(text, format)
    if (typed === null) return BLANK
    const percent = roundTo(typed, decimals)
    if (percent >= 0 && percent <= max) return { value: percent, problem: null }
    return { value: null, problem: `Type a percentage from 0 to ${write(max)}.` }
  }

  return <TypedRow {...row} suffix={suffix} isWhole={decimals === 0} read={read} write={write} />
}

/**
 * A plain number, such as a count of days or hours, with optional limits.
 */
export function NumberField({ decimals = 0, min, max, ...row }: NumberFieldProps) {
  const format = useContext(MoneyFormatContext)

  /** Writes a number without zeros it does not need. */
  function write(value: number): string {
    return writeNumber(value, format.locale, 0, decimals)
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

  return <TypedRow {...row} isWhole={decimals === 0} read={read} write={write} />
}
