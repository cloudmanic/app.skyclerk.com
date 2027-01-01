//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { cx } from '../lib/cx'
import { foldText } from '../lib/text'
import { FieldRow, INPUT_CLASS, type LabelWidth } from './fields'
import { isLetterKey, keepInView, nextByLetter, Popover, popoverRowClass } from './menu'

/** One choice of a select. */
export interface SelectOption<Value> {
  value: Value
  label: string
  /** A quiet second line. */
  detail?: string
  disabled?: boolean
}

export interface SelectFieldProps<Value extends string | number> {
  label: string
  value: Value | null
  options: SelectOption<Value>[]
  onChange: (value: Value) => void
  placeholder?: string
  /** Turns the value into a text box that filters the list. */
  searchable?: boolean
  /** What the list says when the search finds nothing. */
  noMatches?: string
  problem?: string | null
  hint?: string
  disabled?: boolean
  labelWidth?: LabelWidth
}

/** How many options show before the list scrolls. */
const SHOWN = 7

/**
 * Returns the options whose label or detail holds the typed text. Capitals and accents do not count.
 */
function search<Value>(options: SelectOption<Value>[], text: string): SelectOption<Value>[] {
  const wanted = foldText(text.trim())
  if (!wanted) return options
  return options.filter((option) => foldText(option.label).includes(wanted) || foldText(option.detail ?? '').includes(wanted))
}

/**
 * Returns the nearest option that can be chosen, from `start` on in one direction, or -1.
 */
function usable<Value>(options: SelectOption<Value>[], start: number, step: 1 | -1): number {
  for (let at = start; at >= 0 && at < options.length; at += step) if (!options[at].disabled) return at
  return -1
}

/**
 * A line of a form whose value is chosen from a short list that opens in place. Use it up to about 15 options;
 * a long or remote list belongs in a `PickerRow`. The keyboard stays on the value, and the list only shows where it is.
 */
export function SelectField<Value extends string | number>({
  label,
  value,
  options,
  onChange,
  placeholder = 'Choose',
  searchable,
  noMatches = 'Nothing matches.',
  problem,
  hint,
  disabled,
  labelWidth,
}: SelectFieldProps<Value>) {
  const id = useId()
  const anchor = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [isOpen, setIsOpen] = useState(false)
  // What is typed into the search, or null while the box shows the chosen label.
  const [query, setQuery] = useState<string | null>(null)
  const [active, setActive] = useState(-1)

  const chosen = options.find((option) => option.value === value)
  const matches = query === null ? options : search(options, query)
  const current = isOpen ? matches[active] : undefined
  const isSearching = query !== null

  // A label that stands in the text box is selected whole, so that the first letter typed replaces it.
  useLayoutEffect(() => {
    if (!isSearching && input.current && document.activeElement === input.current) input.current.select()
  }, [isOpen, isSearching])

  useLayoutEffect(() => {
    if (isOpen) keepInView(box.current, box.current?.querySelectorAll<HTMLElement>('[role="option"]')[active])
  }, [isOpen, active, matches.length])

  /** Opens the whole list at an option, or at the chosen one. */
  function open(at?: number) {
    setQuery(null)
    setActive(at ?? (chosen && !chosen.disabled ? options.indexOf(chosen) : usable(options, 0, 1)))
    setIsOpen(true)
  }

  /** Closes the list and puts the chosen label back in place of what was typed. */
  function close() {
    setIsOpen(false)
    setQuery(null)
  }

  /** Reports a choice. Choosing what is chosen already changes nothing, so it is not reported. */
  function choose(option: SelectOption<Value> | undefined) {
    if (!option || option.disabled) return
    close()
    if (option.value !== value) onChange(option.value)
  }

  /** Moves the current option, and stops at the ends. */
  function move(start: number, step: 1 | -1) {
    const next = usable(matches, start, step)
    if (next >= 0) setActive(next)
  }

  /** Filters the list by what was typed, and makes the first match the current one. */
  function type(text: string) {
    setQuery(text)
    setActive(usable(search(options, text), 0, 1))
    setIsOpen(true)
  }

  /** Runs the list from the keyboard. */
  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    // While letters are being put together, as in Japanese, the keys belong to the input method.
    if (event.nativeEvent.isComposing || event.key === 'Tab') return
    const isSpace = event.key === ' ' && !searchable
    const byLetter = !searchable && isLetterKey(event)
    if (byLetter) {
      const at = nextByLetter(
        options.map((option) => (option.disabled ? '' : option.label)),
        isOpen ? active : options.findIndex((option) => option === chosen),
        event.key,
      )
      if (!isOpen) open(at < 0 ? undefined : at)
      else if (at >= 0) setActive(at)
    } else if (!isOpen) {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Enter' && !isSpace) return
      open()
    } else if (event.key === 'ArrowDown') move(active + 1, 1)
    else if (event.key === 'ArrowUp') move(active - 1, -1)
    else if (event.key === 'Home') move(0, 1)
    else if (event.key === 'End') move(matches.length - 1, -1)
    else if (event.key === 'Enter' || isSpace) {
      // The Enter that opened the list, still held down, must not choose.
      if (!event.repeat) choose(current)
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  const combobox = {
    id,
    role: 'combobox',
    disabled,
    'aria-haspopup': 'listbox',
    'aria-expanded': isOpen,
    'aria-controls': isOpen ? `${id}list` : undefined,
    'aria-activedescendant': current ? `${id}option${active}` : undefined,
    'aria-describedby': problem || hint ? `${id}note` : undefined,
    'aria-invalid': problem ? true : undefined,
    onKeyDown,
    onBlur: close,
  } as const

  const chevron = <ChevronDown size={16} strokeWidth={2.5} className="shrink-0 text-ink2" aria-hidden="true" />

  return (
    <FieldRow label={label} htmlFor={id} problem={problem} hint={hint} noteId={`${id}note`} labelWidth={labelWidth} className={disabled ? 'opacity-60' : undefined}>
      <div ref={anchor} className="min-w-0 flex-1">
        {searchable ? (
          <div
            className="flex items-center gap-2.5"
            onClick={(event) => {
              if (disabled) return
              input.current?.focus({ preventScroll: true })
              if (!isOpen) open()
              // A press on the text moves the cursor. A press beside it, as on the arrow, closes the list again.
              else if (event.target !== input.current) close()
            }}
          >
            <input
              ref={input}
              type="text"
              value={query ?? chosen?.label ?? ''}
              placeholder={placeholder}
              onChange={(event) => type(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-autocomplete="list"
              className={cx(INPUT_CLASS, 'flex-1 truncate placeholder:!font-semibold placeholder:!text-pen')}
              {...combobox}
            />
            {!disabled && chevron}
          </div>
        ) : (
          <button
            type="button"
            onClick={(event) => {
              // Safari does not give the keyboard to a button that is clicked.
              event.currentTarget.focus({ preventScroll: true })
              if (isOpen) close()
              else open()
            }}
            // Firefox clicks a button when Space comes up, whatever was done with Space going down.
            onKeyUp={(event) => {
              if (event.key === ' ') event.preventDefault()
            }}
            className="flex min-h-[52px] w-full min-w-0 items-center gap-2.5 text-left hover:opacity-80"
            {...combobox}
          >
            <span className={cx('min-w-0 flex-1 truncate', chosen ? 't-field text-ink' : 't-body-strong text-pen')}>{chosen?.label ?? placeholder}</span>
            {!disabled && chevron}
          </button>
        )}
      </div>
      {isOpen && (
        <Popover
          box={box}
          anchor={anchor}
          align="fill"
          rows={SHOWN}
          takesTyping={searchable}
          onClose={close}
          // A press in the list must not take the keyboard from the value, as leaving the value closes the list.
          onMouseDown={(event) => event.preventDefault()}
        >
          <div role="listbox" id={`${id}list`} aria-label={label}>
            {matches.map((option, index) => (
              <div
                key={option.value}
                id={`${id}option${index}`}
                role="option"
                aria-selected={option.value === value}
                aria-disabled={option.disabled || undefined}
                onClick={() => choose(option)}
                onPointerMove={() => {
                  if (!option.disabled && index !== active) setActive(index)
                }}
                className={cx(popoverRowClass(index === active), 'text-ink', option.disabled ? 'opacity-45' : 'cursor-pointer')}
              >
                <span className="min-w-0 flex-1 py-2">
                  <span className="block">{option.label}</span>
                  {option.detail && <span className="t-meta mt-0.5 block text-ink2">{option.detail}</span>}
                </span>
                {option.value === value && <Check size={17} strokeWidth={2.6} className="shrink-0 text-pen" aria-hidden="true" />}
              </div>
            ))}
          </div>
          {matches.length === 0 && (
            <p role="status" className="t-small flex min-h-11 items-center px-3.5 text-ink2">
              {noMatches}
            </p>
          )}
        </Popover>
      )}
    </FieldRow>
  )
}
