//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useId, useState } from 'react'
import { contrastWithWhite, readColor } from '../lib/color'
import { FieldRow, type LabelWidth } from './fields'
import { Looped } from './pen'

export interface SwatchFieldProps {
  label: string
  /** Such as "#2e6ea5". While the typed text is no color, this is the text. */
  value: string
  /** The colors to choose from. The name is read aloud, and shows when the pointer rests on the color. */
  options: { value: string; name: string }[]
  /** Gets "#" and six small digits, or the typed text as it is when that is no color. */
  onChange: (value: string) => void
  problem?: string | null
  labelWidth?: LabelWidth
}

const NO_COLOR = 'Type a color such as #2e6ea5.'

/**
 * A line of a form that holds a color: a few good ones to choose from, and a text box for any other. The chosen one
 * is circled in pen, so that nobody has to tell two colors apart to see it.
 */
export function SwatchField({ label, value, options, onChange, problem, labelWidth }: SwatchFieldProps) {
  const id = useId()
  // What was typed, what it was reported as, and if it was left while it was no color. Once the value is another one,
  // all of it is out of date.
  const [typed, setTyped] = useState<{ text: string; value: string; isLeft: boolean } | null>(null)
  const current = typed?.value === value ? typed : null
  const color = readColor(value)
  const text = current?.text ?? value
  const shown = problem || (current?.isLeft && color === null ? NO_COLOR : null)
  // A half-typed color can be a light one for a moment, so this waits until the text is left.
  const isLight = color !== null && text === value && contrastWithWhite(color) < 3
  const hint = isLight ? 'This color is light, so the title will be dark.' : undefined

  /** Reports the color that the text stands for. A problem goes at once, but a new one waits until the text is left. */
  function type(next: string) {
    const found = readColor(next)
    setTyped({ text: next, value: found ?? next, isLeft: !found && Boolean(current?.isLeft) })
    onChange(found ?? next)
  }

  /** Writes the color out in full, or says that the text is none. */
  function leave() {
    setTyped(color ? null : { text, value, isLeft: true })
  }

  return (
    <FieldRow label={label} problem={shown} hint={hint} noteId={`${id}note`} labelWidth={labelWidth}>
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 py-[15px]">
        <fieldset className="flex min-w-0 flex-wrap sm:gap-x-[9px]">
          <legend className="sr-only">{label}</legend>
          {options.map((option) => (
            <label key={option.value} title={option.name} className="relative flex size-[34px] cursor-pointer items-center justify-center hover:opacity-80">
              <input
                type="radio"
                // The name ties the colors together for the arrow keys.
                name={id}
                value={option.value}
                checked={readColor(option.value) === color}
                onChange={() => onChange(readColor(option.value) ?? option.value)}
                aria-label={option.name}
                className="peer sr-only"
              />
              <Looped on={readColor(option.value) === color} outset={3} className="size-[34px] rounded-[4px] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-[3px] peer-focus-visible:outline-pen">
                {/* High contrast colors would paint all of them the same. */}
                <span className="size-6 rounded-full border border-(--swatch-edge) forced-color-adjust-none" style={{ backgroundColor: option.value }} />
              </Looped>
            </label>
          ))}
        </fieldset>
        <input
          type="text"
          value={text}
          onChange={(event) => type(event.target.value)}
          onBlur={leave}
          // Enter sends the form without leaving the text.
          onKeyDown={(event) => {
            if (event.key === 'Enter') leave()
          }}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-label={`${label} code`}
          aria-invalid={shown ? true : undefined}
          aria-describedby={shown || hint ? `${id}note` : undefined}
          // As wide as its text, so that it ends the row, and starts at the colors where there is no room beside them. The
          // size is for browsers that cannot fit a box to its text.
          size={7}
          className="t-body-strong field-sizing-content min-h-11 max-w-full min-w-[68px] bg-transparent text-ink caret-pen outline-none"
        />
      </div>
    </FieldRow>
  )
}
