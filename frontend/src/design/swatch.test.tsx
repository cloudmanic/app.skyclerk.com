//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { SwatchField, type SwatchFieldProps } from './swatch'

const OPTIONS = [
  { value: '#2e6ea5', name: 'Blue' },
  { value: '#272F32', name: 'Slate' },
  { value: '#1f7a6d', name: 'Teal' },
]
const NO_COLOR = 'Type a color such as #2e6ea5.'
const LIGHT = 'This color is light, so the title will be dark.'

/** Holds the color the way a screen does, and reports every change. */
function Held({ start = '#2e6ea5', onChange, problem, children }: { start?: string; onChange?: (value: string) => void; problem?: SwatchFieldProps['problem']; children?: ReactNode }) {
  const [value, setValue] = useState(start)
  return (
    <>
      <SwatchField
        label="Accent color"
        value={value}
        options={OPTIONS}
        problem={problem}
        onChange={(next) => {
          setValue(next)
          onChange?.(next)
        }}
      />
      <button type="button" onClick={() => setValue('#123456')}>
        Load
      </button>
      {children}
    </>
  )
}

/** Returns the text box. */
const box = () => screen.getByRole('textbox', { name: 'Accent color code' })

/** Returns the names of the colors that are chosen, and of those that are circled. */
function chosen() {
  const radios = screen.getAllByRole('radio') as HTMLInputElement[]
  return {
    checked: radios.filter((radio) => radio.checked).map((radio) => radio.getAttribute('aria-label')),
    circled: radios.filter((radio) => radio.closest('label')?.querySelector('svg')).map((radio) => radio.getAttribute('aria-label')),
  }
}

describe('SwatchField', () => {
  it('is a group of named colors with the chosen one circled, and says its code', () => {
    render(<Held start="#272f32" />)
    expect(screen.getByRole('group', { name: 'Accent color' })).toBeInTheDocument()
    expect(screen.getAllByRole('radio').map((radio) => radio.getAttribute('aria-label'))).toEqual(['Blue', 'Slate', 'Teal'])
    expect(screen.getByTitle('Teal')).toBeInTheDocument()
    expect(chosen()).toEqual({ checked: ['Slate'], circled: ['Slate'] })
    expect(box()).toHaveValue('#272f32')
  })

  it('chooses the color that is pressed, in small letters', async () => {
    const onChange = vi.fn()
    render(<Held onChange={onChange} />)
    await userEvent.click(screen.getByTitle('Slate'))
    expect(onChange.mock.calls).toEqual([['#272f32']])
    expect(chosen().circled).toEqual(['Slate'])
  })

  it('is one stop for Tab, and the arrow keys choose', async () => {
    const onChange = vi.fn()
    render(<Held onChange={onChange} />)
    await userEvent.tab()
    expect(screen.getByRole('radio', { name: 'Blue' })).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowLeft}')
    expect(onChange.mock.calls.flat()).toEqual(['#272f32', '#1f7a6d', '#272f32'])
    expect(screen.getByRole('radio', { name: 'Slate' })).toHaveFocus()
    await userEvent.tab()
    expect(box()).toHaveFocus()
  })

  it.each([
    ['#1F7A6D', '#1f7a6d', ['Teal']],
    ['1f7a6d', '#1f7a6d', ['Teal']],
    ['#26a', '#2266aa', []],
  ])('takes %s', async (typed, color, circled) => {
    const onChange = vi.fn()
    render(<Held onChange={onChange} />)
    await userEvent.clear(box())
    await userEvent.type(box(), typed)
    expect(onChange).toHaveBeenLastCalledWith(color)
    expect(box()).toHaveValue(typed)
    await userEvent.tab()
    expect(box()).toHaveValue(color)
    expect(chosen()).toEqual({ checked: circled, circled })
    expect(box()).toBeValid()
  })

  it('reports a text that is no color as it is, and says so once it is left', async () => {
    const onChange = vi.fn()
    render(<Held onChange={onChange} />)
    await userEvent.clear(box())
    await userEvent.type(box(), 'blue')
    expect(onChange).toHaveBeenLastCalledWith('blue')
    expect(chosen()).toEqual({ checked: [], circled: [] })
    expect(screen.queryByRole('alert')).toBeNull()
    await userEvent.tab()
    expect(screen.getByRole('alert')).toHaveTextContent(NO_COLOR)
    expect(box()).toHaveValue('blue')
    expect(box()).toBeInvalid()
    expect(box()).toHaveAccessibleDescription(NO_COLOR)

    // The message goes when it is solved, and does not come back while another color is typed.
    await userEvent.clear(box())
    await userEvent.type(box(), '#123')
    expect(screen.queryByRole('alert')).toBeNull()
    await userEvent.type(box(), '4')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says it before Enter sends the form, and forgets it when a color is pressed', async () => {
    render(<Held />)
    await userEvent.clear(box())
    await userEvent.keyboard('{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent(NO_COLOR)
    await userEvent.click(screen.getByTitle('Teal'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(box()).toHaveValue('#1f7a6d')
    // A new problem waits again until the text is left.
    await userEvent.type(box(), '{Backspace}')
    expect(box()).toHaveValue('#1f7a6')
    expect(screen.queryByRole('alert')).toBeNull()
    await userEvent.tab()
    expect(screen.getByRole('alert')).toHaveTextContent(NO_COLOR)
  })

  it('shows a color from outside in place of what was typed', async () => {
    render(<Held />)
    await userEvent.type(box(), 'zz')
    await userEvent.click(screen.getByRole('button', { name: 'Load' }))
    expect(box()).toHaveValue('#123456')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('warns of a light color, but not while it is typed', async () => {
    render(<Held />)
    expect(screen.queryByText(LIGHT)).toBeNull()
    await userEvent.clear(box())
    await userEvent.type(box(), 'fed24f')
    expect(screen.queryByText(LIGHT)).toBeNull()
    await userEvent.tab()
    expect(screen.getByText(LIGHT)).toBeInTheDocument()
    expect(box()).toBeValid()
    expect(box()).toHaveAccessibleDescription(LIGHT)
  })

  it('shows the problem of the screen first', () => {
    render(<Held problem="Not this one." start="#ffffff" />)
    expect(screen.getByRole('alert')).toHaveTextContent('Not this one.')
    expect(screen.queryByText(LIGHT)).toBeNull()
    expect(box()).toBeInvalid()
  })
})
