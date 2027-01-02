//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode, type RefAttributes } from 'react'
import { ChevronRight, CircleX, Eye, EyeOff, Search } from 'lucide-react'
import { cx } from '../lib/cx'
import { formatDayLong, parseDay, toDayString } from '../lib/dates'
import { PenSign } from './pen'
import type { MoneyFlow } from './marks'

/** How much room the labels of a form get. Use one width within a group, so that the values line up. */
export type LabelWidth = 'regular' | 'wide'

/** The width of a label, and the indent that puts the line under a field below its value. */
const LABEL_WIDTHS: Record<LabelWidth, { label: string; note: string }> = {
  regular: { label: 'w-[86px]', note: 'pl-24' },
  wide: { label: 'w-[120px] md:w-[150px]', note: 'pl-[130px] md:pl-40' },
}

interface FieldRowProps {
  label: string
  /** The id of the control the label belongs to. */
  htmlFor?: string
  /** What is wrong with the value, shown in red under the field. */
  problem?: string | null
  /** A quiet line of help under the field. */
  hint?: string
  /** The id to give the line under the field, so that the control can name it as its description. */
  noteId?: string
  labelWidth?: LabelWidth
  children: ReactNode
  className?: string
}

/**
 * One line of a form: its italic label in front, the value after it. Put fields in a `RuledStack` or a `RowGroup`.
 */
export function FieldRow({ label, htmlFor, problem, hint, noteId, labelWidth = 'regular', children, className }: FieldRowProps) {
  const widths = LABEL_WIDTHS[labelWidth]
  return (
    <div className={cx('flex flex-col', className)}>
      <div className="flex min-h-14 items-center gap-2.5">
        <label htmlFor={htmlFor} className={cx('t-label shrink-0 cursor-default', widths.label, problem ? 'text-out' : 'text-ink2')}>
          {label}
        </label>
        <div className="flex min-w-0 flex-1 items-center">{children}</div>
      </div>
      {problem && (
        <p role="alert" id={noteId} className={cx('t-meta pb-[9px] text-out', widths.note)}>
          {problem}
        </p>
      )}
      {hint && !problem && (
        <p id={noteId} className={cx('t-meta pb-[9px] text-ink2', widths.note)}>
          {hint}
        </p>
      )}
    </div>
  )
}

/** The kinds of text a field takes, which set the keyboard and the browser's autofill. */
export type TextKind = 'text' | 'name' | 'email' | 'password' | 'new-password' | 'number' | 'tel' | 'url'

interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'type'>, RefAttributes<HTMLInputElement> {
  label: string
  value: string
  onChange: (value: string) => void
  kind?: TextKind
  problem?: string | null
  hint?: string
  labelWidth?: LabelWidth
  /**
   * Leaves the label row out, for a field inside a row or a table. The label then names the field for screen readers
   * and stands in it while it is empty. Passwords have no bare form.
   */
  bare?: boolean
}

/** The classes of a text box in a form row. Every part that takes typed text in a row uses them. */
export const INPUT_CLASS = 't-field min-h-[52px] w-full min-w-0 bg-transparent text-ink caret-pen outline-none placeholder:font-sans placeholder:text-[15px] placeholder:font-medium'

/**
 * A line of a form that takes typed text. Passwords get an eye to show what was typed.
 */
export function TextField({ label, value, onChange, kind = 'text', problem, hint, labelWidth, bare, id, className, ...rest }: TextFieldProps) {
  const ownId = useId()
  const inputId = id ?? ownId
  const [shows, setShows] = useState(false)
  const isSecret = kind === 'password' || kind === 'new-password'
  const type = isSecret ? (shows ? 'text' : 'password') : kind === 'email' ? 'email' : kind === 'tel' ? 'tel' : kind === 'url' ? 'url' : 'text'
  const autoComplete =
    kind === 'email' ? 'email' : kind === 'password' ? 'current-password' : kind === 'new-password' ? 'new-password' : kind === 'tel' ? 'tel' : undefined
  const note = problem || hint
  const input = (
    <input
      id={inputId}
      type={type}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      inputMode={kind === 'number' ? 'numeric' : undefined}
      autoComplete={autoComplete}
      autoCapitalize={kind === 'name' ? 'words' : kind === 'text' ? undefined : 'none'}
      autoCorrect={kind === 'text' ? undefined : 'off'}
      spellCheck={kind === 'text' ? undefined : false}
      aria-label={bare ? label : undefined}
      aria-invalid={problem ? true : undefined}
      aria-describedby={note ? `${inputId}note` : undefined}
      placeholder={bare ? label : undefined}
      className={INPUT_CLASS}
      {...rest}
    />
  )
  if (bare) {
    return (
      <div className={cx('min-w-0', className)}>
        {input}
        {note && (
          <p id={`${inputId}note`} role={problem ? 'alert' : undefined} className={cx('t-meta pb-[9px]', problem ? 'text-out' : 'text-ink2')}>
            {note}
          </p>
        )}
      </div>
    )
  }
  return (
    <FieldRow label={label} htmlFor={inputId} problem={problem} hint={hint} noteId={`${inputId}note`} labelWidth={labelWidth} className={cx(rest.disabled && 'opacity-60', className)}>
      {input}
      {isSecret && (
        <button
          type="button"
          onClick={() => setShows((was) => !was)}
          aria-label={shows ? 'Hide password' : 'Show password'}
          aria-pressed={shows}
          className="flex size-11 shrink-0 items-center justify-center text-ink2 hover:text-ink"
        >
          {shows ? <EyeOff size={18} strokeWidth={2.2} /> : <Eye size={18} strokeWidth={2.2} />}
        </button>
      )}
    </FieldRow>
  )
}

interface NoteFieldProps {
  label?: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  problem?: string | null
  maxLength?: number
  disabled?: boolean
  labelWidth?: LabelWidth
}

/**
 * A line of a form that takes a note of several lines and grows with what is typed.
 */
export function NoteField({ label = 'Note', value, onChange, placeholder, problem, maxLength, disabled, labelWidth }: NoteFieldProps) {
  const id = useId()
  const area = useRef<HTMLTextAreaElement>(null)
  // A textarea does not grow by itself, so its height follows its content after every change.
  useEffect(() => {
    const element = area.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${Math.min(element.scrollHeight, 220)}px`
  }, [value])
  return (
    <FieldRow label={label} htmlFor={id} problem={problem} noteId={`${id}note`} labelWidth={labelWidth} className={disabled ? 'opacity-60' : undefined}>
      <textarea
        id={id}
        ref={area}
        rows={1}
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}note` : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={cx(INPUT_CLASS, 'min-h-0 resize-none py-4 leading-snug')}
      />
    </FieldRow>
  )
}

interface SearchFieldProps {
  value: string
  onChange: (value: string) => void
  /** Runs when Enter is pressed and when the field is cleared. */
  onSubmit?: () => void
  placeholder?: string
  label?: string
  autoFocus?: boolean
  className?: string
}

/**
 * The search box: a white field with a magnifying glass and a way to clear it.
 */
export function SearchField({ value, onChange, onSubmit, placeholder = 'Search', label, autoFocus, className }: SearchFieldProps) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit?.()
      }}
      className={cx(
        'flex min-h-[46px] items-center gap-2.5 border border-(--field-edge) bg-field pl-3.5 text-field-ink focus-within:outline-2 focus-within:outline-pen',
        value ? 'pr-0.5' : 'pr-3.5',
        className,
      )}
    >
      <Search size={18} strokeWidth={2.6} className="shrink-0" aria-hidden="true" />
      <input
        ref={input}
        type="search"
        value={value}
        autoFocus={autoFocus}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label ?? placeholder}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        className="t-body h-[46px] min-w-0 flex-1 bg-transparent caret-pen outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onChange('')
            onSubmit?.()
            // The button goes away with the text, and would take the keyboard with it.
            input.current?.focus()
          }}
          className="flex h-11 w-9 shrink-0 items-center justify-center opacity-70 hover:opacity-100"
        >
          <CircleX size={18} strokeWidth={2.2} />
        </button>
      )}
    </form>
  )
}

interface FigureFieldProps {
  label?: string
  value: string
  onChange: (value: string) => void
  /** The currency symbol drawn in front of the digits. */
  symbol: string
  problem?: string | null
  flow?: MoneyFlow
  autoFocus?: boolean
  /** Words right after the digits, such as "an hour". */
  suffix?: string
}

/**
 * An amount while it is typed, as big as the figure it becomes. It sits in a hero.
 * The digits shrink as more are typed, because an input cannot shrink its own text.
 */
export function FigureField({ label = 'Amount', value, onChange, symbol, problem, flow, autoFocus, suffix }: FigureFieldProps) {
  const id = useId()
  const count = symbol.length + Math.max(value.length, 4)
  const size = `clamp(28px, min(60px, calc((100cqw - ${suffix ? 92 : 8}px) / ${(count * 0.62).toFixed(2)})), 60px)`
  const input = (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      autoFocus={autoFocus}
      value={value}
      placeholder="0.00"
      aria-label={label}
      aria-invalid={problem ? true : undefined}
      aria-describedby={cx(suffix && `${id}suffix`, problem && `${id}problem`) || undefined}
      onChange={(event) => onChange(event.target.value)}
      className={cx('min-w-0 bg-transparent caret-pen outline-none placeholder:text-ink2/55 [font:inherit]', suffix ? 'absolute inset-0 w-full' : 'flex-1')}
    />
  )
  return (
    <div className="group @container flex flex-col gap-1.5">
      <label htmlFor={id} className={cx('t-money-huge flex items-baseline gap-0.5', suffix ? 'min-h-[72px]' : 'min-h-[78px]', flow === 'in' ? 'text-in' : flow === 'out' ? 'text-out' : 'text-ink')} style={{ fontSize: size }}>
        <span aria-hidden="true">{symbol}</span>
        {suffix ? (
          <>
            {/* An input does not get as wide as its text, so an unseen copy of the text makes the room for it. */}
            <span className="relative min-w-0">
              <span aria-hidden="true" className="invisible block overflow-hidden pr-[0.06em] whitespace-pre">
                {value || '0.00'}
              </span>
              {input}
            </span>
            <span id={`${id}suffix`} className="t-verb ml-2 shrink-0 tracking-normal">
              {suffix}
            </span>
          </>
        ) : (
          input
        )}
      </label>
      <span aria-hidden="true" className={cx('block h-0.5', problem ? 'bg-out' : 'bg-rule group-focus-within:bg-pen')} />
      {problem && (
        <p id={`${id}problem`} role="alert" className="t-meta text-out">
          {problem}
        </p>
      )}
    </div>
  )
}

interface PickerRowProps {
  label: string
  /** The chosen value. Leave it empty to show the placeholder in pen colour. */
  value?: ReactNode
  placeholder?: string
  problem?: string | null
  /** A quiet line of help under the value. */
  hint?: string
  onClick: () => void
  /** Something drawn in front of the value, such as a contact's avatar. */
  leading?: ReactNode
  disabled?: boolean
  labelWidth?: LabelWidth
  /** The id of the button, for a form that sends the keyboard to a wrong field. */
  id?: string
}

/**
 * A line of a form whose value is picked from a list. Clicking it opens the picker.
 */
export function PickerRow({ label, value, placeholder = 'Choose', problem, hint, onClick, leading, disabled, labelWidth, id }: PickerRowProps) {
  const noteId = useId()
  const hasValue = value !== undefined && value !== null && value !== ''
  // A value that is drawn, such as a name with a picture, cannot be put into words here, so the row then reads out what it shows.
  const spoken = !hasValue ? placeholder : typeof value === 'string' || typeof value === 'number' ? String(value) : null
  return (
    <button
      type="button"
      id={id}
      onClick={onClick}
      disabled={disabled}
      // A button cannot be invalid to a screen reader. This is how a form finds the row that is wrong.
      data-invalid={problem ? true : undefined}
      className="block w-full text-left hover:opacity-80 active:opacity-55 disabled:opacity-60"
      aria-label={spoken === null ? undefined : `${label}: ${spoken}`}
      aria-describedby={problem || hint ? noteId : undefined}
    >
      <FieldRow label={label} problem={problem} hint={hint} noteId={noteId} labelWidth={labelWidth}>
        <span className="flex min-w-0 flex-1 items-center gap-2.5">
          {hasValue && leading}
          <span className={cx('min-w-0 flex-1 truncate', hasValue ? 't-field text-ink' : 't-body-strong text-pen')}>{hasValue ? value : placeholder}</span>
          {!disabled && <ChevronRight size={15} strokeWidth={2.5} className="shrink-0 text-ink2" aria-hidden="true" />}
        </span>
      </FieldRow>
    </button>
  )
}

interface DateFieldProps {
  label?: string
  /** The day as "2026-12-23". Blank is no day. */
  value: string
  onChange: (value: string) => void
  /** What the field shows without a day. */
  placeholder?: string
  /** Lets the day be taken away again. Without it a day that is cleared becomes today. */
  canBeBlank?: boolean
  problem?: string | null
  hint?: string
  min?: string
  max?: string
  disabled?: boolean
  labelWidth?: LabelWidth
}

/**
 * A line of a form that holds a day. It reads "Thu, Dec 10, 2026" and opens the browser's own calendar,
 * which every phone and computer already knows how to use.
 */
export function DateField({ label = 'Date', value, onChange, placeholder = 'Choose a date', canBeBlank, problem, hint, min, max, disabled, labelWidth }: DateFieldProps) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const day = parseDay(value)
  /** Opens the browser's calendar, or puts the keyboard in the field where there is none. */
  function open() {
    const element = input.current
    if (!element || disabled) return
    try {
      element.showPicker()
    } catch {
      element.focus()
    }
  }
  return (
    <FieldRow label={label} htmlFor={id} problem={problem} hint={hint} noteId={`${id}note`} labelWidth={labelWidth} className={disabled ? 'opacity-60' : undefined}>
      <div className={cx('relative flex min-h-[52px] min-w-0 flex-1 items-center gap-2 outline-pen has-[input:focus-visible]:outline-2', !disabled && 'hover:opacity-80')} onClick={open}>
        <span aria-hidden="true" className={cx('min-w-0 flex-1 truncate', day ? 't-field text-ink' : 't-body-strong text-pen')}>
          {day ? formatDayLong(day) : placeholder}
        </span>
        {!disabled && <ChevronRight size={15} strokeWidth={2.5} className="shrink-0 text-ink2" aria-hidden="true" />}
        <input
          id={id}
          ref={input}
          type="date"
          value={value}
          min={min}
          max={max}
          disabled={disabled}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem || hint ? `${id}note` : undefined}
          onChange={(event) => onChange(event.target.value || (canBeBlank ? '' : toDayString(new Date())))}
          className={cx('absolute inset-0 size-full opacity-0', !disabled && 'cursor-pointer')}
        />
      </div>
      {/* Not every browser's calendar has a way to clear the day. */}
      {canBeBlank && day && !disabled && (
        <button
          type="button"
          aria-label={`Clear ${label}`}
          onClick={() => {
            onChange('')
            // This button goes away with the day, and the keyboard must not get lost with it.
            input.current?.focus()
          }}
          className="flex h-11 w-9 shrink-0 items-center justify-end text-ink2 hover:text-ink"
        >
          <CircleX size={18} strokeWidth={2.2} aria-hidden="true" />
        </button>
      )}
    </FieldRow>
  )
}

interface CheckMarkProps {
  on: boolean
  round?: boolean
}

/**
 * The box of a checkbox, ticked in pen when on.
 */
export function CheckMark({ on, round }: CheckMarkProps) {
  return (
    <span aria-hidden="true" className={cx('relative inline-block size-6 shrink-0 border-[1.5px]', round ? 'rounded-full' : 'rounded-[3px]', on ? 'border-rule2' : 'border-rule2/55')}>
      {on && <PenSign kind="tick" size={26} className="absolute -top-[7px] left-[2px] animate-fade" />}
    </span>
  )
}

interface CheckboxRowProps {
  label: ReactNode
  /** A quiet second line under the label. */
  detail?: ReactNode
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  className?: string
}

/**
 * A checkbox with its label. The whole row can be clicked.
 */
export function CheckboxRow({ label, detail, checked, onChange, disabled, className }: CheckboxRowProps) {
  return (
    <label className={cx('flex min-h-11 cursor-pointer items-start gap-3 py-2.5', disabled && 'opacity-50', className)}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} className="peer sr-only" />
      <span className="rounded-[3px] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-pen">
        <CheckMark on={checked} />
      </span>
      <span className="min-w-0 flex-1 pt-0.5">
        <span className="t-body-strong block text-ink">{label}</span>
        {detail && <span className="t-meta mt-0.5 block text-ink2">{detail}</span>}
      </span>
    </label>
  )
}
