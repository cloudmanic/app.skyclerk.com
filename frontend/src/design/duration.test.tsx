//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { DurationField, type DurationFieldProps } from './duration'

const UNREADABLE = 'Type a time such as 1:30, 1.5 or 90m.'
const TOO_LONG = 'A day has 24 hours.'

interface HeldProps extends Partial<DurationFieldProps> {
  start?: number | null
}

/** Holds the value of the field the way a screen does, with buttons for what a screen can change. */
function Held({ start = null, onChange, format = 'hhmm', ...props }: HeldProps) {
  const [value, setValue] = useState(start)
  const [shown, setShown] = useState(format)
  return (
    <>
      <DurationField
        {...props}
        format={shown}
        value={value}
        onChange={(next) => {
          setValue(next)
          onChange?.(next)
        }}
      />
      <button type="button" onClick={() => setValue(2700)}>
        Set to 45 minutes
      </button>
      <button type="button" onClick={() => setShown('decimal')}>
        Use decimals
      </button>
    </>
  )
}

/** Returns the text box of the field. */
const box = () => screen.getByRole('textbox')

/** Returns the region that says how the text was read. */
const preview = () => document.querySelector('[aria-live="polite"]')

describe('DurationField', () => {
  it('reports the seconds of what is typed, and shows how it was read', async () => {
    const onChange = vi.fn()
    render(<Held onChange={onChange} />)
    await userEvent.type(box(), '90m')
    expect(onChange).toHaveBeenLastCalledWith(5400)
    expect(preview()).toHaveTextContent('= 1:30')
  })

  it.each([
    ['90m', 'hhmm', '1:30'],
    ['90m', 'decimal', '1.50'],
    ['1,5', 'hhmm', '1:30'],
    ['1h 30m', 'decimal', '1.50'],
    ['1.333', 'hhmm', '1:20'],
    ['24', 'hhmm', '24:00'],
    [' 2 ', 'hhmm', '2:00'],
    ['0', 'hhmm', '0:00'],
  ] as const)('leaves "%s" alone while it is typed and writes it as %s after that', async (typed, format, tidy) => {
    render(<Held format={format} />)
    await userEvent.type(box(), typed)
    expect(box()).toHaveValue(typed)
    await userEvent.tab()
    expect(box()).toHaveValue(tidy)
    expect(preview()).toBeEmptyDOMElement()
  })

  it('does not change a time by tidying it', async () => {
    const onChange = vi.fn()
    render(<Held onChange={onChange} />)
    await userEvent.type(box(), '1.333')
    await userEvent.tab()
    await userEvent.click(box())
    await userEvent.tab()
    expect(onChange).toHaveBeenLastCalledWith(4799)
  })

  it('leaves the preview out when it would repeat the text', async () => {
    render(<Held start={5400} />)
    await userEvent.click(box())
    expect(preview()).toBeEmptyDOMElement()
    await userEvent.type(box(), '{Backspace}')
    expect(preview()).toBeEmptyDOMElement()
    await userEvent.type(box(), '5')
    expect(preview()).toBeEmptyDOMElement()
    await userEvent.clear(box())
    await userEvent.type(box(), '2')
    expect(preview()).toHaveTextContent('= 2:00')
  })

  it.each([
    ['lunch', UNREADABLE],
    ['1:5', UNREADABLE],
    ['-1', UNREADABLE],
    ['25', TOO_LONG],
    ['24:01', TOO_LONG],
    ['2000', TOO_LONG],
  ])('says what is wrong with "%s" once the field is left, and keeps the text', async (typed, problem) => {
    const onChange = vi.fn()
    const onProblem = vi.fn()
    render(<Held onChange={onChange} onProblem={onProblem} />)
    await userEvent.type(box(), typed)
    expect(screen.queryByRole('alert')).toBeNull()
    await userEvent.tab()
    expect(screen.getByRole('alert')).toHaveTextContent(problem)
    expect(box()).toHaveValue(typed)
    expect(box()).toBeInvalid()
    expect(box()).toHaveAccessibleDescription(problem)
    expect(onChange).toHaveBeenLastCalledWith(null)
    expect(onProblem).toHaveBeenLastCalledWith(problem)
  })

  it('takes a problem back as soon as the text is right', async () => {
    const onProblem = vi.fn()
    render(<Held onProblem={onProblem} />)
    await userEvent.type(box(), '25')
    await userEvent.tab()
    await userEvent.type(box(), 'm')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(onProblem).toHaveBeenLastCalledWith(null)
  })

  it('takes longer times when it is told to', async () => {
    const onChange = vi.fn()
    render(<Held onChange={onChange} max={144_000} />)
    await userEvent.type(box(), '40')
    await userEvent.tab()
    expect(box()).toHaveValue('40:00')
    await userEvent.clear(box())
    await userEvent.type(box(), '41')
    await userEvent.tab()
    expect(screen.getByRole('alert')).toHaveTextContent('The most is 40:00.')
  })

  it('holds a budget of more hours than one entry of time can have', async () => {
    const onChange = vi.fn()
    render(<Held onChange={onChange} format="decimal" max={360_000_000} />)
    await userEvent.type(box(), '1200')
    await userEvent.tab()
    expect(onChange).toHaveBeenLastCalledWith(4_320_000)
    expect(box()).toHaveValue('1200.00')
  })

  it.each([
    ['100001', 'This budget is too large.'],
    ['soon', 'Type a time such as 30, 1:30 or 90m.'],
  ])('says what is wrong with "%s" in the words of the screen', async (typed, problem) => {
    render(<Held max={360_000_000} tooMuch="This budget is too large." unreadable="Type a time such as 30, 1:30 or 90m." />)
    await userEvent.type(box(), typed)
    await userEvent.tab()
    expect(screen.getByRole('alert')).toHaveTextContent(problem)
  })

  it('shows other words while it is empty, and words after the time', () => {
    render(<Held placeholder="none" suffix="a month" />)
    expect(box()).toHaveAttribute('placeholder', 'none')
    expect(box()).toHaveAccessibleDescription('a month')
  })

  it('reports blank as null, and blank is not a problem', async () => {
    const onChange = vi.fn()
    render(<Held start={5400} onChange={onChange} />)
    await userEvent.clear(box())
    await userEvent.tab()
    expect(onChange).toHaveBeenLastCalledWith(null)
    expect(box()).toHaveValue('')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('takes a new value from the screen', async () => {
    render(<Held start={5400} />)
    await userEvent.clear(box())
    await userEvent.type(box(), 'lunch')
    await userEvent.click(screen.getByRole('button', { name: 'Set to 45 minutes' }))
    expect(box()).toHaveValue('0:45')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('follows the time format of the business when it arrives late', async () => {
    render(<Held start={5400} />)
    await userEvent.click(screen.getByRole('button', { name: 'Use decimals' }))
    expect(box()).toHaveValue('1.50')
  })

  it.each(['lunch', '1:30'])('does not rewrite a typed "%s" when the format changes under it', async (typed) => {
    render(<Held />)
    await userEvent.type(box(), typed)
    // This press does not take the keyboard from the field, as a late reply of the server would not.
    fireEvent.click(screen.getByRole('button', { name: 'Use decimals' }))
    expect(box()).toHaveValue(typed)
  })

  it('shows the value again after it is left, when the screen did not take the change', async () => {
    render(<DurationField value={5400} onChange={() => {}} format="hhmm" />)
    await userEvent.clear(box())
    await userEvent.type(box(), '9')
    expect(box()).toHaveValue('9')
    await userEvent.tab()
    expect(box()).toHaveValue('1:30')
  })

  it('sends its form on Enter, and tells of a problem first', async () => {
    const calls: (string | null)[] = []
    render(
      <form
        onSubmit={(event) => {
          event.preventDefault()
          calls.push('submit')
        }}
      >
        <DurationField value={null} onChange={() => {}} onProblem={(problem) => calls.push(problem)} format="hhmm" />
      </form>,
    )
    await userEvent.type(box(), 'lunch{Enter}')
    expect(calls).toEqual([UNREADABLE, 'submit'])
    expect(screen.getByRole('alert')).toHaveTextContent(UNREADABLE)
  })

  it('is called Time, asks for text keys and shows what zero looks like', () => {
    const { rerender } = render(<DurationField value={null} onChange={() => {}} format="hhmm" />)
    expect(screen.getByLabelText('Time')).toHaveAttribute('inputmode', 'text')
    expect(box()).toHaveAttribute('placeholder', '0:00')
    rerender(<DurationField label="Budget" value={null} onChange={() => {}} format="decimal" />)
    expect(screen.getByLabelText('Budget')).toHaveAttribute('placeholder', '0.00')
  })

  it('shows a hint until there is a problem, and the problem of the screen before its own', () => {
    const { rerender } = render(<DurationField value={null} onChange={() => {}} format="hhmm" hint="Blank starts a timer." />)
    expect(box()).toHaveAccessibleDescription('Blank starts a timer.')
    rerender(<DurationField value={null} onChange={() => {}} format="hhmm" hint="Blank starts a timer." problem="Type how long." />)
    expect(screen.getByRole('alert')).toHaveTextContent('Type how long.')
    expect(screen.queryByText('Blank starts a timer.')).toBeNull()
  })

  it('keeps its text on Escape, which closes the sheet it is in', async () => {
    render(<Held />)
    await userEvent.type(box(), 'lunch{Escape}')
    expect(box()).toHaveValue('lunch')
  })

  it('can be switched off', () => {
    render(<DurationField value={5400} onChange={() => {}} format="hhmm" disabled />)
    expect(box()).toBeDisabled()
  })
})

describe('DurationField without its row', () => {
  it('has a name for screen readers and no label to see', () => {
    render(<Held bare label="Brand guide, Wednesday" />)
    expect(screen.getByRole('textbox', { name: 'Brand guide, Wednesday' })).toBeInTheDocument()
    expect(screen.queryByText('Brand guide, Wednesday')).toBeNull()
  })

  it('tells the screen and screen readers what is wrong, and draws no message of its own', async () => {
    const onProblem = vi.fn()
    render(<Held bare onProblem={onProblem} />)
    await userEvent.type(box(), 'lunch')
    await userEvent.tab()
    expect(onProblem).toHaveBeenLastCalledWith(UNREADABLE)
    expect(box()).toBeInvalid()
    expect(box()).toHaveAccessibleDescription(UNREADABLE)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('leaves Enter and the arrow keys to the grid around it', async () => {
    const keys: string[] = []
    render(
      <div onKeyDown={(event) => keys.push(`${event.key}${event.defaultPrevented ? ' taken' : ''}`)}>
        <Held bare start={5400} />
      </div>,
    )
    await userEvent.type(box(), '{Enter}{ArrowDown}{ArrowLeft}')
    expect(keys).toEqual(['Enter', 'ArrowDown', 'ArrowLeft'])
  })

  it.each([
    [null, 'lunch', ''],
    [null, '2', ''],
    [5400, 'lunch', '1:30'],
    [5400, '25', '1:30'],
    [5400, '9', '1:30'],
  ])('with %s saved lets the grid put that back on Escape after "%s"', async (saved, typed, shown) => {
    const onProblem = vi.fn()

    /** A grid of one cell that puts back the saved time on Escape. */
    function Grid() {
      const [value, setValue] = useState(saved)
      return (
        <div
          onKeyDown={(event) => {
            if (event.key === 'Escape') setValue(saved)
          }}
        >
          <DurationField bare value={value} onChange={setValue} onProblem={onProblem} format="hhmm" />
        </div>
      )
    }

    render(<Grid />)
    await userEvent.clear(box())
    await userEvent.type(box(), `${typed}{Enter}{Escape}`)
    expect(box()).toHaveValue(shown)
    expect(box()).toHaveFocus()
    expect(box()).toBeValid()
    expect(onProblem.mock.lastCall?.[0] ?? null).toBeNull()
  })

  it('is outlined in red only without the keyboard, so that the focus ring can be seen', () => {
    render(<DurationField bare value={null} onChange={() => {}} format="hhmm" problem="Type how long." />)
    expect(box()).toHaveClass('not-focus-visible:outline-out')
    expect(box()).not.toHaveClass('outline-out')
  })

  it('still shows how the text was read', async () => {
    render(<Held bare />)
    await userEvent.type(box(), '90m')
    expect(preview()).toHaveTextContent('= 1:30')
  })
})

describe('DurationField in a table of a form', () => {
  it('has a name for screen readers, and shows what is wrong under it', async () => {
    const onChange = vi.fn()
    render(<Held bare="table" label="Hours for Design" format="decimal" placeholder="none" onChange={onChange} />)
    const field = screen.getByRole('textbox', { name: 'Hours for Design' })
    expect(field).toHaveAttribute('inputmode', 'text')
    expect(field).toHaveAttribute('placeholder', 'none')
    await userEvent.type(field, '1:30')
    await userEvent.tab()
    expect(onChange).toHaveBeenLastCalledWith(5400)
    expect(field).toHaveValue('1.50')
    await userEvent.clear(field)
    expect(onChange).toHaveBeenLastCalledWith(null)
    await userEvent.type(field, 'lunch')
    await userEvent.tab()
    expect(screen.getByRole('alert')).toHaveTextContent(UNREADABLE)
  })

  it('can be switched off', () => {
    render(<Held bare="table" disabled />)
    expect(box()).toBeDisabled()
  })
})
