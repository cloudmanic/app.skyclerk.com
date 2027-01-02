//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useId, type ReactNode } from 'react'
import { cx } from '../lib/cx'
import { useMedia } from '../lib/useMedia'
import { CheckMark } from './fields'
import { Marked } from './pen'

export interface ToggleProps {
  label: string
  /** A quiet second line under the label. */
  detail?: string
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  /** Why the switch could not be changed, shown in red under it. */
  problem?: string | null
  /** The id of the switch, for a label that stands somewhere else. */
  id?: string
  /**
   * Draws the switch alone, for a row or a table. The label then names it for screen readers, and the row says in
   * its own words what the switch does.
   */
  bare?: boolean
}

/**
 * A setting that is on or off, with its switch at the end of the row. The whole row can be pressed. It only
 * reports the change; the screen decides when to save. To put something in a set, use `CheckboxRow`.
 */
export function Toggle({ label, detail, checked, onChange, disabled, problem, id: ownId, bare }: ToggleProps) {
  const id = useId()
  const row = (
    <label
      className={cx('relative items-center', bare ? 'inline-flex min-h-11 shrink-0' : 'flex min-h-[58px] gap-3 py-[9px]', disabled ? 'cursor-default opacity-45' : 'cursor-pointer')}
    >
      {!bare && (
        <span className="min-w-0 flex-1">
          <span id={`${id}label`} className="t-body-strong block text-ink">
            {label}
          </span>
          {detail && (
            <span id={`${id}detail`} className="t-meta mt-0.5 block text-ink2">
              {detail}
            </span>
          )}
        </span>
      )}
      <input
        id={ownId}
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        // Named by the label alone, so that a screen reader reads the detail after the state and not as part of the name.
        aria-labelledby={bare ? undefined : `${id}label`}
        aria-label={bare ? label : undefined}
        aria-invalid={problem ? true : undefined}
        aria-describedby={cx(detail && !bare && `${id}detail`, problem && `${id}problem`) || undefined}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={cx(
          'relative h-[26px] w-[46px] shrink-0 rounded-full border-[1.5px] transition-colors duration-100',
          'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-pen',
          checked ? 'border-btn bg-btn' : 'border-ink2',
        )}
      >
        <span className={cx('absolute top-[3.5px] left-[3.5px] size-4 rounded-full transition-transform duration-100', checked ? 'translate-x-5 bg-(--btn-icon)' : 'bg-ink2')} />
      </span>
    </label>
  )
  if (!problem) return row
  return (
    <div>
      {row}
      <p id={`${id}problem`} role="alert" className="t-meta pb-[9px] text-out">
        {problem}
      </p>
    </div>
  )
}

/** One answer of a `RadioGroup`. */
export interface RadioOption<Value> {
  value: Value
  label: string
  /** The line that explains the answer. */
  detail?: string
  disabled?: boolean
  /** What belongs to the answer and stands under it in `rows`, such as the field that it opens. */
  below?: ReactNode
}

/** A window in which one of two columns is wide enough for three cards, with the mark beside each name. */
export const CARDS_FIT = '(min-width: 1320px)'

export interface RadioGroupProps<Value extends string> {
  /** What is asked, for screen readers. The heading people see is the section's. */
  label: string
  value: Value | null
  options: RadioOption<Value>[]
  onChange: (value: Value) => void
  /** `cards` sets two to four answers side by side. Where a column of a form has no room for them they are rows. */
  look?: 'rows' | 'cards'
  problem?: string | null
}

/**
 * One choice where each answer needs a line of explanation. Like a field, it draws only the lines between its
 * answers; the `RowGroup` or form section around it draws the line above and the line below.
 */
export function RadioGroup<Value extends string>({ label, value, options, onChange, look = 'rows', problem }: RadioGroupProps<Value>) {
  const id = useId()
  const isWide = useMedia(CARDS_FIT)
  const isCards = look === 'cards' && isWide
  return (
    <fieldset className="w-full min-w-0" aria-describedby={problem ? `${id}problem` : undefined}>
      <legend className="sr-only">{label}</legend>
      <div className={isCards ? 'grid' : undefined} style={isCards ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` } : undefined}>
        {options.map((option, index) => {
          const isOn = option.value === value
          const labelId = `${id}label${index}`
          const detailId = `${id}detail${index}`
          const mark = (
            <span className="flex shrink-0 rounded-full peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-pen">
              <CheckMark on={isOn} round />
            </span>
          )
          return (
            <div key={option.value} className={cx('border-rule', isCards ? 'border-r last:border-r-0' : 'border-b last:border-b-0')}>
              <label
                className={cx(
                  'relative flex',
                  isCards ? cx('h-full flex-wrap content-start items-center gap-x-3 gap-y-2 py-4 pr-4', index === 0 ? 'pl-2.5' : 'pl-[19px]') : 'min-h-11 items-start gap-3 py-2.5',
                  option.disabled ? 'cursor-default opacity-45' : 'cursor-pointer',
                )}
              >
                <input
                  type="radio"
                  // The name ties the answers together for the arrow keys. It is made here, so that two groups never mix.
                  name={id}
                  value={option.value}
                  checked={isOn}
                  disabled={option.disabled}
                  onChange={() => onChange(option.value)}
                  aria-labelledby={labelId}
                  aria-describedby={option.detail ? detailId : undefined}
                  className="peer sr-only"
                />
                {isCards ? (
                  <>
                    <span className="min-w-0 flex-1">
                      <Marked on={isOn} outset={6} className={cx('t-choice', isOn ? 'text-on-sun' : 'text-ink')}>
                        <span id={labelId}>{option.label}</span>
                      </Marked>
                    </span>
                    {mark}
                    {option.detail && (
                      <span id={detailId} className="t-meta basis-full text-ink2">
                        {option.detail}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    {mark}
                    <span className="min-w-0 flex-1 pt-0.5">
                      <span id={labelId} className="t-body-strong block text-ink">
                        {option.label}
                      </span>
                      {option.detail && (
                        <span id={detailId} className="t-meta mt-0.5 block text-ink2">
                          {option.detail}
                        </span>
                      )}
                    </span>
                  </>
                )}
              </label>
              {look === 'rows' && option.below && <div className="border-t border-rule">{option.below}</div>}
            </div>
          )
        })}
      </div>
      {problem && (
        <p id={`${id}problem`} role="alert" className="t-meta border-t border-rule py-[9px] text-out">
          {problem}
        </p>
      )}
    </fieldset>
  )
}
