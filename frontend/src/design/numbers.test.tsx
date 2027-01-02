//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { CURRENCIES } from '../features/more/currencies'
import { MoneyFormatContext, type MoneyFormat } from '../lib/money'
import { MoneyField, NumberField, PercentField, readCents, writeCents, type MoneyFieldProps, type NumberFieldProps, type PercentFieldProps } from './numbers'

const GERMANY: MoneyFormat = { currency: 'EUR', locale: 'de-DE' }

const NOT_MONEY = 'Type an amount, such as 1,200.'
const BELOW_ZERO = 'This cannot be less than zero.'

/** What a screen gives one of the fields, apart from the value it holds. */
interface HeldProps {
  start?: number | null
  onChange?: (value: number | null) => void
  onProblem?: (problem: string | null) => void
  format?: MoneyFormat
  children: (props: { value: number | null; onChange: (value: number | null) => void; onProblem?: (problem: string | null) => void }) => ReactNode
}

/** Holds the value of a field the way a screen does, with a button to go to and one that sets another value. */
function Held({ start = null, onChange, onProblem, format, children }: HeldProps) {
  const [value, setValue] = useState(start)
  return (
    <MoneyFormatContext.Provider value={format ?? { currency: 'USD', locale: 'en-US' }}>
      {children({
        value,
        onProblem,
        onChange: (next) => {
          setValue(next)
          onChange?.(next)
        },
      })}
      <button type="button" onClick={() => setValue(700)}>
        Set to 700
      </button>
    </MoneyFormatContext.Provider>
  )
}

/** Returns the text box of the field on screen. */
const box = () => screen.getByRole('textbox')

/** Types into the field, leaves it, and returns what it reported and what it then shows. */
async function typeAndLeave(typed: string, field: HeldProps['children'], format?: MoneyFormat) {
  const onChange = vi.fn()
  const onProblem = vi.fn()
  render(
    <Held onChange={onChange} onProblem={onProblem} format={format}>
      {field}
    </Held>,
  )
  if (typed) await userEvent.type(box(), typed)
  else {
    await userEvent.type(box(), '5')
    await userEvent.clear(box())
  }
  // Nothing is tidied or called wrong while the person is still typing.
  expect(box()).toHaveValue(typed)
  expect(screen.queryByRole('alert')).toBeNull()
  await userEvent.tab()
  return { reported: onChange.mock.lastCall?.[0], shown: (box() as HTMLInputElement).value, problem: screen.queryByRole('alert')?.textContent ?? null, told: onProblem.mock.lastCall?.[0] ?? null }
}

/** Draws a money field with the props a test adds. */
function money(props: Partial<MoneyFieldProps> = {}): HeldProps['children'] {
  return (held) => <MoneyField label="Rate" {...held} {...props} />
}

/** Draws a percent field with the props a test adds. */
function percent(props: Partial<PercentFieldProps> = {}): HeldProps['children'] {
  return (held) => <PercentField label="Tax" {...held} {...props} />
}

/** Draws a number field with the props a test adds. */
function number(props: Partial<NumberFieldProps> = {}): HeldProps['children'] {
  return (held) => <NumberField label="Day" {...held} {...props} />
}

describe('MoneyField', () => {
  it.each<[typed: string, reported: number | null, shown: string, problem: string | null]>([
    ['1200', 120000, '1,200.00', null],
    ['$1,200.5', 120050, '1,200.50', null],
    ['1.005', 101, '1.01', null],
    ['.5', 50, '0.50', null],
    ['', null, '', null],
    ['   ', null, '', null],
    ['abc', null, 'abc', NOT_MONEY],
    ['-5', null, '-5', BELOW_ZERO],
    ['-$5.00', null, '-$5.00', BELOW_ZERO],
    ['\u22125', null, '\u22125', BELOW_ZERO],
    ['-0', null, '-0', BELOW_ZERO],
    ['0', 0, '0.00', null],
    ['12.', 1200, '12.00', null],
    ['$ 1 200.00', 120000, '1,200.00', null],
    ['US$5', 500, '5.00', null],
    ['USD 5', 500, '5.00', null],
    ['+5', 500, '5.00', null],
    ['9999999.99', 999999999, '9,999,999.99', null],
    ['1.5k', null, '1.5k', NOT_MONEY],
    ['5-', null, '5-', NOT_MONEY],
    ['-', null, '-', NOT_MONEY],
    ['.', null, '.', NOT_MONEY],
    ['99999999999999999999', null, '99999999999999999999', NOT_MONEY],
  ])('reads %j as %j and shows %j after', async (typed, reported, shown, problem) => {
    expect(await typeAndLeave(typed, money())).toEqual({ reported, shown, problem, told: problem })
  })

  it.each<[typed: string, reported: number | null, shown: string, problem: string | null]>([
    ['1.200,50', 120050, '1.200,50', null],
    ['1200,5', 120050, '1.200,50', null],
    ['1.200', 120000, '1.200,00', null],
    ['1.200,50 €', 120050, '1.200,50', null],
    ['abc', null, 'abc', 'Type an amount, such as 1.200.'],
  ])('reads %j in Germany as %j', async (typed, reported, shown, problem) => {
    expect(await typeAndLeave(typed, money(), GERMANY)).toEqual({ reported, shown, problem, told: problem })
  })

  it('takes amounts below zero when the screen allows them', async () => {
    expect(await typeAndLeave('-1200.5', money({ allowsNegative: true }))).toEqual({ reported: -120050, shown: '-1,200.50', problem: null, told: null })
  })

  it('takes a pasted amount with its sign and spaces', async () => {
    const onChange = vi.fn()
    render(<Held onChange={onChange}>{money()}</Held>)
    await userEvent.click(box())
    await userEvent.paste(' $1,200.00 ')
    expect(onChange).toHaveBeenCalledExactlyOnceWith(120000)
    await userEvent.tab()
    expect(box()).toHaveValue('1,200.00')
  })

  it('writes the value it starts with, and nothing for blank', () => {
    const { unmount } = render(<Held start={9500}>{money()}</Held>)
    expect(box()).toHaveValue('95.00')
    unmount()
    render(<Held>{money({ placeholder: '0.00' })}</Held>)
    expect(box()).toHaveValue('')
    expect(screen.getByPlaceholderText('0.00')).toBe(box())
  })

  it('writes a currency without cents without them, unless that would hide some', async () => {
    const yen = { currency: 'JPY', locale: 'en-US' }
    render(
      <Held start={120000} format={yen}>
        {money()}
      </Held>,
    )
    expect(box()).toHaveValue('1,200')
    await userEvent.clear(box())
    await userEvent.type(box(), '12.5')
    await userEvent.tab()
    expect(box()).toHaveValue('12.50')
  })

  it('still works for a locale or a currency this browser does not know', () => {
    render(
      <Held start={120000} format={{ currency: '', locale: 'not a locale' }}>
        {money()}
      </Held>,
    )
    expect(box()).toHaveValue('1,200.00')
  })

  it('reports on every change and keeps the text as typed', async () => {
    const onChange = vi.fn()
    render(<Held onChange={onChange}>{money()}</Held>)
    await userEvent.type(box(), '1.50')
    expect(onChange.mock.calls.map(([cents]) => cents)).toEqual([100, 100, 150, 150])
    expect(box()).toHaveValue('1.50')
  })

  it('takes a new value from outside, and drops the problem of the old text', async () => {
    const onProblem = vi.fn()
    render(<Held onProblem={onProblem}>{money()}</Held>)
    await userEvent.type(box(), 'abc')
    await userEvent.tab()
    expect(onProblem).toHaveBeenLastCalledWith(NOT_MONEY)
    await userEvent.click(screen.getByRole('button', { name: 'Set to 700' }))
    expect(box()).toHaveValue('7.00')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(onProblem).toHaveBeenLastCalledWith(null)
  })

  it('keeps the text when the value from outside is the one it just reported', async () => {
    render(<Held>{money()}</Held>)
    await userEvent.type(box(), '7')
    await userEvent.click(screen.getByRole('button', { name: 'Set to 700' }))
    await userEvent.type(box(), '{Backspace}{Backspace}{Backspace}')
    expect(box()).toHaveValue('7')
    fireEvent.click(screen.getByRole('button', { name: 'Set to 700' }))
    expect(box()).toHaveValue('7')
  })

  it('shows the value again after it is left, when the screen did not take the change', async () => {
    render(<MoneyField label="Rate" value={9500} onChange={() => {}} />)
    await userEvent.clear(box())
    await userEvent.type(box(), '7')
    expect(box()).toHaveValue('7')
    await userEvent.tab()
    expect(box()).toHaveValue('95.00')
  })

  it('takes the problem away as soon as it is solved, and says so once', async () => {
    const onProblem = vi.fn()
    render(<Held onProblem={onProblem}>{money()}</Held>)
    await userEvent.type(box(), '-5')
    await userEvent.tab()
    expect(screen.getByRole('alert')).toHaveTextContent(BELOW_ZERO)
    await userEvent.clear(box())
    expect(screen.queryByRole('alert')).toBeNull()
    await userEvent.type(box(), '5')
    expect(onProblem.mock.calls).toEqual([[BELOW_ZERO], [null]])
  })

  it('tells of a problem before Enter sends the form, and does not tidy under the cursor', async () => {
    const seen = vi.fn()
    const onProblem = vi.fn()
    render(
      <form
        onSubmit={(event) => {
          event.preventDefault()
          seen(onProblem.mock.lastCall?.[0])
        }}
      >
        <MoneyField label="Rate" value={null} onChange={() => {}} onProblem={onProblem} />
      </form>,
    )
    await userEvent.type(box(), 'abc{Enter}')
    expect(seen).toHaveBeenCalledExactlyOnceWith(NOT_MONEY)
    await userEvent.clear(box())
    await userEvent.type(box(), '5{Enter}')
    expect(seen).toHaveBeenLastCalledWith(null)
    expect(box()).toHaveValue('5')
  })

  it.each([
    ['Enter', (input: HTMLElement) => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))],
    ['leaving', (input: HTMLElement) => input.blur()],
  ])('tells of a problem before %s is over, because the form can be sent right after', async (_, press) => {
    const onProblem = vi.fn()
    render(<Held onProblem={onProblem}>{money()}</Held>)
    await userEvent.type(box(), 'abc')
    act(() => {
      press(box())
      // Effects wait for the end of `act`, as they can wait until after the form is sent in a browser.
      expect(onProblem).toHaveBeenCalledExactlyOnceWith(NOT_MONEY)
    })
    expect(onProblem).toHaveBeenCalledOnce()
  })

  it('shows the problem of the screen before its own', async () => {
    render(<Held>{money({ problem: 'The rate is too high.' })}</Held>)
    await userEvent.type(box(), 'abc')
    await userEvent.tab()
    expect(screen.getByRole('alert')).toHaveTextContent('The rate is too high.')
    expect(box()).toHaveAttribute('aria-invalid', 'true')
  })

  it('is named by its label and described by its suffix and its hint', () => {
    render(<Held>{money({ suffix: 'an hour', hint: 'Before tax.' })}</Held>)
    expect(screen.getByLabelText('Rate')).toBe(box())
    expect(box()).toHaveAccessibleDescription('an hour Before tax.')
    expect(screen.getByText('$')).toHaveAttribute('aria-hidden', 'true')
  })

  it('takes the keyboard from a press on the sign or the suffix', async () => {
    render(<Held>{money({ suffix: 'an hour' })}</Held>)
    await userEvent.click(screen.getByText('an hour'))
    expect(box()).toHaveFocus()
  })

  it('is a text box with the decimal keys, because a number box changes on scroll and refuses a comma', () => {
    render(<Held>{money()}</Held>)
    expect(box()).toHaveAttribute('type', 'text')
    expect(box()).toHaveAttribute('inputmode', 'decimal')
  })

  it('can be switched off and takes the wide label', () => {
    render(<Held start={100}>{money({ disabled: true, labelWidth: 'wide' })}</Held>)
    expect(box()).toBeDisabled()
    expect(screen.getByText('Rate')).toHaveClass('md:w-[150px]')
  })

  it('shows no label in a cell of a table, but still has its name', () => {
    render(<Held start={12000}>{money({ bare: true, suffix: 'an hour' })}</Held>)
    expect(screen.queryByText('Rate')).toBeNull()
    expect(screen.getByRole('textbox', { name: 'Rate' })).toHaveValue('120.00')
    expect(box()).toHaveClass('text-right')
    expect(box()).toHaveAccessibleDescription('an hour')
  })

  it('reads and tidies in a cell of a table as it does in a row', async () => {
    expect(await typeAndLeave('1200', money({ bare: true }))).toEqual({ reported: 120000, shown: '1,200.00', problem: null, told: null })
  })

  it('says under the field what is wrong in a cell of a table, and ties it to the field', async () => {
    expect(await typeAndLeave('abc', money({ bare: true, hint: 'Before tax.' }))).toEqual({ reported: null, shown: 'abc', problem: NOT_MONEY, told: NOT_MONEY })
    expect(box()).toHaveAccessibleDescription(NOT_MONEY)
    expect(box()).toBeInvalid()
    await userEvent.clear(box())
    expect(box()).toHaveAccessibleDescription('Before tax.')
  })

  it('can be switched off in a cell of a table', () => {
    render(<Held start={100}>{money({ bare: true, disabled: true })}</Held>)
    expect(box()).toBeDisabled()
  })
})

describe('every currency on offer', () => {
  /** Leaves a field without typing, and returns what it then shows and what is wrong with it. */
  function pass(field: HeldProps['children'], start: number, format: MoneyFormat) {
    const { unmount } = render(
      <Held start={start} format={format}>
        {field}
      </Held>,
    )
    const before = (box() as HTMLInputElement).value
    fireEvent.blur(box())
    const after = { text: (box() as HTMLInputElement).value, problem: screen.queryByRole('alert')?.textContent ?? null }
    unmount()
    return { before, ...after }
  }

  it.each(CURRENCIES.map(({ code, locale }) => [code, locale]))('reads back what it writes in %s', (currency, locale) => {
    const format = { currency, locale }
    for (const [field, value] of [
      [money({ allowsNegative: true }), -123450],
      [number({ decimals: 3 }), 1.125],
    ] as const) {
      const { before, text, problem } = pass(field, value, format)
      expect({ text, problem }).toEqual({ text: before, problem: null })
    }
  })
})

describe('PercentField', () => {
  const RANGE = 'Type a percentage from 0 to 100.'

  it.each<[typed: string, reported: number | null, shown: string, problem: string | null]>([
    ['8.25', 8.25, '8.25', null],
    ['8.250', 8.25, '8.25', null],
    ['8.25%', 8.25, '8.25', null],
    ['8.255', 8.26, '8.26', null],
    ['0', 0, '0', null],
    ['100', 100, '100', null],
    ['101', null, '101', RANGE],
    ['-5', null, '-5', RANGE],
    ['abc', null, 'abc', RANGE],
    ['', null, '', null],
  ])('reads %j as %j', async (typed, reported, shown, problem) => {
    expect(await typeAndLeave(typed, percent())).toEqual({ reported, shown, problem, told: problem })
  })

  it('follows its own limit and decimals', async () => {
    expect(await typeAndLeave('251', percent({ max: 250, decimals: 0 }))).toMatchObject({ reported: null, problem: 'Type a percentage from 0 to 250.' })
    expect(box()).toHaveAttribute('inputmode', 'numeric')
  })

  it('reads and writes a decimal comma', async () => {
    expect(await typeAndLeave('8,25', percent(), GERMANY)).toMatchObject({ reported: 8.25, shown: '8,25' })
  })

  it('ends with a percent sign unless the screen has better words', () => {
    const { unmount } = render(<Held>{percent()}</Held>)
    expect(box()).toHaveAccessibleDescription('%')
    unmount()
    render(<Held>{percent({ suffix: '% of the budget' })}</Held>)
    expect(box()).toHaveAccessibleDescription('% of the budget')
  })
})

describe('NumberField', () => {
  const DAYS = { min: 1, max: 31 }

  it.each<[typed: string, props: Partial<NumberFieldProps>, reported: number | null, shown: string, problem: string | null]>([
    ['0', DAYS, null, '0', 'Type a number from 1 to 31.'],
    ['32', DAYS, null, '32', 'Type a number from 1 to 31.'],
    ['abc', DAYS, null, 'abc', 'Type a number from 1 to 31.'],
    ['31', DAYS, 31, '31', null],
    ['', DAYS, null, '', null],
    ['12abc', {}, null, '12abc', 'Type a number.'],
    ['-5', {}, -5, '-5', null],
    ['-5', { min: 0 }, null, '-5', BELOW_ZERO],
    ['abc', { min: 0 }, null, 'abc', 'Type a number.'],
    ['1', { min: 2 }, null, '1', 'Type a number of 2 or more.'],
    ['1,001', { max: 1000 }, null, '1,001', 'Type a number of 1,000 or less.'],
    ['1200', {}, 1200, '1,200', null],
    ['1,200', { plain: true }, 1200, '1200', null],
    ['1200', { plain: true, max: 1000 }, null, '1200', 'Type a number of 1,000 or less.'],
    ['2.5', {}, 3, '3', null],
    ['2.50', { decimals: 1 }, 2.5, '2.5', null],
  ])('reads %j with %j as %j', async (typed, props, reported, shown, problem) => {
    expect(await typeAndLeave(typed, number(props))).toEqual({ reported, shown, problem, told: problem })
  })

  it('has the plain number keys without decimals, and the decimal keys with them', () => {
    const { unmount } = render(<Held>{number()}</Held>)
    expect(box()).toHaveAttribute('inputmode', 'numeric')
    unmount()
    render(<Held>{number({ decimals: 2 })}</Held>)
    expect(box()).toHaveAttribute('inputmode', 'decimal')
  })
})

describe('readCents and writeCents', () => {
  const DOLLARS: MoneyFormat = { currency: 'USD', locale: 'en-US' }

  it('read what they write, in whole cents', () => {
    expect(writeCents(12050, DOLLARS)).toBe('120.50')
    expect(readCents('120.5', DOLLARS)).toEqual({ value: 12050, problem: null })
    expect(writeCents(120050, GERMANY)).toBe('1.200,50')
    expect(readCents('1.200,50', GERMANY)).toEqual({ value: 120050, problem: null })
    expect(writeCents(500000, { currency: 'JPY', locale: 'ja-JP' })).toBe('5,000')
  })

  it('tell a blank text from one that is no amount', () => {
    expect(readCents(' ', DOLLARS)).toEqual({ value: null, problem: null })
    expect(readCents('1.5k', DOLLARS)).toEqual({ value: null, problem: NOT_MONEY })
    expect(readCents('-5', DOLLARS)).toEqual({ value: null, problem: BELOW_ZERO })
    expect(readCents('-5', DOLLARS, true)).toEqual({ value: -500, problem: null })
  })
})
