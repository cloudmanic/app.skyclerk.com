//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useContext, useId, useRef, type Ref } from 'react'
import { FieldRow, INPUT_CLASS, type LabelWidth } from '../../design/fields'
import { readPercent, useTypedText, writePercent } from '../../design/numbers'
import { cx } from '../../lib/cx'
import { MoneyFormatContext } from '../../lib/money'

/** The server keeps this many decimals of a percentage. */
export const PERCENT_DECIMALS = 3

interface TaxFieldProps {
  /** "Tax" or "Second tax". A screen reader hears "Tax name" and "Tax percentage". */
  label: string
  name: string
  onName: (name: string) => void
  /** 8.25 means 8.25%. Null is blank. */
  percent: number | null
  onPercent: (percent: number | null) => void
  /** Hears what is wrong with the typed percentage when it is left, and null when it is right again. */
  onProblem?: (problem: string | null) => void
  /** What the screen found wrong with each of the two. */
  nameProblem?: string | null
  percentProblem?: string | null
  /** The box of the name, for a screen that gives it the keyboard. */
  nameRef?: Ref<HTMLInputElement>
  labelWidth?: LabelWidth
}

/**
 * A line of a form that holds a tax: what it is called and how much it is.
 */
export function TaxField({ label, name, onName, percent, onPercent, onProblem, nameProblem, percentProblem, nameRef, labelWidth }: TaxFieldProps) {
  const id = useId()
  const format = useContext(MoneyFormatContext)
  const box = useRef<HTMLInputElement>(null)
  const { text, found, type, leave, check } = useTypedText({
    value: percent,
    onChange: onPercent,
    onProblem,
    read: (typed) => readPercent(typed, format, PERCENT_DECIMALS),
    write: (value) => writePercent(value, format, PERCENT_DECIMALS),
  })
  const shownPercent = percentProblem || found
  const problem = [nameProblem, shownPercent].filter(Boolean).join(' ')
  const noteId = `${id}note`
  return (
    <FieldRow label={label} htmlFor={`${id}name`} problem={problem} noteId={noteId} labelWidth={labelWidth}>
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <input
          id={`${id}name`}
          ref={nameRef}
          type="text"
          autoComplete="off"
          value={name}
          placeholder="Sales tax"
          onChange={(event) => onName(event.target.value)}
          aria-label={`${label} name`}
          aria-invalid={nameProblem ? true : undefined}
          aria-describedby={nameProblem ? noteId : undefined}
          className={cx(INPUT_CLASS, 'flex-1')}
        />
        {/* A press on the sign is meant for the number. */}
        <div className="flex shrink-0 cursor-text items-center gap-4" onClick={() => box.current?.focus()}>
          <input
            ref={box}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={text}
            placeholder="0"
            onChange={(event) => type(event.target.value)}
            onBlur={leave}
            onKeyDown={(event) => {
              if (event.key === 'Enter') check()
            }}
            aria-label={`${label} percentage`}
            aria-invalid={shownPercent ? true : undefined}
            aria-describedby={cx(`${id}sign`, shownPercent && noteId)}
            className={cx(INPUT_CLASS, '!w-20 text-right')}
          />
          <span id={`${id}sign`} className="t-body text-ink2">
            %
          </span>
        </div>
      </div>
    </FieldRow>
  )
}
