//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef, useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { MoneyFormatContext } from '../../lib/money'
import { TaxField } from './TaxField'

const PROBLEM = 'Type a percentage from 0 to 100.'

interface HeldProps {
  label?: string
  start?: number | null
  locale?: string
  onPercent?: (percent: number | null) => void
  onProblem?: (problem: string | null) => void
  nameProblem?: string
  percentProblem?: string
}

/** Holds both values the way a screen does, and reports the percentage. */
function Held({ label = 'Tax', start = 8.25, locale = 'en-US', onPercent, ...rest }: HeldProps) {
  const [name, setName] = useState('Sales tax')
  const [percent, setPercent] = useState(start)
  return (
    <MoneyFormatContext.Provider value={{ currency: 'USD', locale }}>
      <TaxField
        label={label}
        name={name}
        onName={setName}
        percent={percent}
        onPercent={(next) => {
          setPercent(next)
          onPercent?.(next)
        }}
        {...rest}
      />
    </MoneyFormatContext.Provider>
  )
}

/** Returns the box of the name, and that of the percentage. */
const nameBox = (label = 'Tax') => screen.getByRole('textbox', { name: `${label} name` })
const percentBox = (label = 'Tax') => screen.getByRole('textbox', { name: `${label} percentage` })

describe('TaxField', () => {
  it('has a name and a percentage, each with a name of its own', async () => {
    const onPercent = vi.fn()
    render(<Held onPercent={onPercent} />)
    expect(nameBox()).toHaveValue('Sales tax')
    expect(nameBox()).toHaveAttribute('placeholder', 'Sales tax')
    expect(percentBox()).toHaveValue('8.25')
    expect(percentBox()).toHaveAccessibleDescription('%')
    await userEvent.clear(nameBox())
    await userEvent.type(nameBox(), 'GST')
    expect(nameBox()).toHaveValue('GST')
    expect(onPercent).not.toHaveBeenCalled()
  })

  it('names the two after its label', () => {
    render(<Held label="Second tax" />)
    expect(nameBox('Second tax')).toBeInTheDocument()
    expect(percentBox('Second tax')).toBeInTheDocument()
  })

  it.each([
    ['8,25', 'en-US', 8.25, '8.25'],
    ['8,25', 'de-DE', 8.25, '8,25'],
    ['7.1254 %', 'en-US', 7.125, '7.125'],
    ['5.00', 'en-US', 5, '5'],
    ['0', 'en-US', 0, '0'],
    ['', 'en-US', null, ''],
  ])('reads %j in %s as %s', async (typed, locale, percent, shown) => {
    const onPercent = vi.fn()
    const onProblem = vi.fn()
    render(<Held start={12} locale={locale} onPercent={onPercent} onProblem={onProblem} />)
    await userEvent.clear(percentBox())
    if (typed) await userEvent.type(percentBox(), typed)
    await userEvent.tab()
    expect(onPercent).toHaveBeenLastCalledWith(percent)
    expect(percentBox()).toHaveValue(shown)
    expect(onProblem.mock.calls.filter(([problem]) => problem)).toEqual([])
  })

  it.each(['five', '101', '-1'])('says what is wrong with %j when it is left', async (typed) => {
    const onPercent = vi.fn()
    const onProblem = vi.fn()
    render(<Held onPercent={onPercent} onProblem={onProblem} />)
    await userEvent.clear(percentBox())
    await userEvent.type(percentBox(), typed)
    expect(screen.queryByRole('alert')).toBeNull()
    await userEvent.tab()
    expect(onPercent).toHaveBeenLastCalledWith(null)
    expect(onProblem).toHaveBeenLastCalledWith(PROBLEM)
    expect(screen.getByRole('alert')).toHaveTextContent(PROBLEM)
    expect(percentBox()).toBeInvalid()
    expect(percentBox()).toHaveAccessibleDescription(`% ${PROBLEM}`)
    expect(nameBox()).toBeValid()
  })

  it('tells of a problem before Enter sends the form', async () => {
    const onProblem = vi.fn()
    render(<Held onProblem={onProblem} />)
    await userEvent.type(percentBox(), 'x{Enter}')
    expect(onProblem).toHaveBeenLastCalledWith(PROBLEM)
  })

  it('shows what the screen found, at the box it is about', () => {
    render(<Held nameProblem="Too long." percentProblem="Fill in the first tax before the second." />)
    expect(screen.getByRole('alert')).toHaveTextContent('Too long. Fill in the first tax before the second.')
    expect(nameBox()).toBeInvalid()
    expect(percentBox()).toBeInvalid()
  })

  it('takes the keyboard from a press on its label or its sign, and from the screen', async () => {
    const nameRef = createRef<HTMLInputElement>()
    render(<TaxField label="Tax" name="" onName={() => {}} percent={null} onPercent={() => {}} nameRef={nameRef} />)
    await userEvent.click(screen.getByText('%'))
    expect(percentBox()).toHaveFocus()
    await userEvent.click(screen.getByText('Tax'))
    expect(nameBox()).toHaveFocus()
    expect(nameRef.current).toBe(nameBox())
  })
})
