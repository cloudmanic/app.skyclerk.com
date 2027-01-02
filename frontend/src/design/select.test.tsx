//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Modal } from './modal'
import { SelectField, type SelectFieldProps, type SelectOption } from './select'

const TERMS: SelectOption<number>[] = [
  { value: 0, label: 'Due on receipt' },
  { value: 15, label: 'Net 15', detail: 'Two weeks' },
  { value: 30, label: 'Net 30' },
  { value: 45, label: 'Net 45', disabled: true },
  { value: 60, label: 'Net 60' },
]

const PLACES: SelectOption<string>[] = [
  { value: 'at', label: 'Austria' },
  { value: 'br', label: 'São Paulo', detail: 'Brazil' },
  { value: 'pt', label: 'Lisboa', detail: 'Portugal' },
]

/** Holds the value the way a screen does, and has a button after the field. */
function Held<Value extends string | number>({ start, onChange, ...rest }: Omit<SelectFieldProps<Value>, 'value' | 'onChange'> & { start: Value | null; onChange?: (value: Value) => void }) {
  const [value, setValue] = useState(start)
  return (
    <>
      <SelectField
        {...rest}
        value={value}
        onChange={(next) => {
          setValue(next)
          onChange?.(next)
        }}
      />
      <button type="button">After</button>
    </>
  )
}

/** Returns the control of the field on screen. */
const box = () => screen.getByRole('combobox')

/** Returns one option of the open list. */
const option = (name: string | RegExp) => screen.getByRole('option', { name })

/** Returns the option the keyboard is on, as a screen reader finds it. */
function current(): HTMLElement | null {
  const id = box().getAttribute('aria-activedescendant')
  return id ? document.getElementById(id) : null
}

describe('SelectField', () => {
  it('is a named combobox that shows the chosen label', () => {
    render(<Held label="Terms" start={30} options={TERMS} />)
    expect(screen.getByRole('combobox', { name: 'Terms' })).toHaveTextContent('Net 30')
    expect(box()).toHaveAttribute('aria-expanded', 'false')
    expect(box()).not.toHaveAttribute('aria-controls')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('asks for a choice when there is none, in its own words or the screen\'s', () => {
    const { rerender } = render(<SelectField label="Terms" value={null} onChange={() => {}} options={TERMS} />)
    expect(box()).toHaveTextContent('Choose')
    rerender(<SelectField label="Terms" value={null} onChange={() => {}} options={TERMS} placeholder="Choose the terms" />)
    expect(box()).toHaveTextContent('Choose the terms')
  })

  it('takes a value of 0 as a choice', () => {
    render(<SelectField label="Terms" value={0} onChange={() => {}} options={TERMS} />)
    expect(box()).toHaveTextContent('Due on receipt')
  })

  it('chooses by mouse, and keeps the keyboard on the value', async () => {
    const onChange = vi.fn()
    render(<Held label="Terms" start={30} options={TERMS} onChange={onChange} />)
    await userEvent.click(box())
    expect(screen.getByRole('listbox', { name: 'Terms' })).toHaveAttribute('id', box().getAttribute('aria-controls'))
    expect(box()).toHaveAttribute('aria-expanded', 'true')
    expect(option('Net 30')).toHaveAttribute('aria-selected', 'true')
    expect(option(/Net 15/)).toHaveAttribute('aria-selected', 'false')
    expect(box()).toHaveFocus()

    await userEvent.click(option(/Net 15/))
    expect(onChange).toHaveBeenCalledExactlyOnceWith(15)
    expect(box()).toHaveTextContent('Net 15')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(box()).toHaveFocus()
  })

  it.each(['{ArrowDown}', '{Enter}', '[Space]', '{ArrowUp}'])('opens with %s on the chosen option', async (key) => {
    const onChange = vi.fn()
    render(<Held label="Terms" start={30} options={TERMS} onChange={onChange} />)
    await userEvent.tab()
    await userEvent.keyboard(key)
    expect(current()).toBe(option('Net 30'))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('chooses by keyboard, skips what is disabled, and stops at the ends', async () => {
    const onChange = vi.fn()
    render(<Held label="Terms" start={30} options={TERMS} onChange={onChange} />)
    await userEvent.tab()
    await userEvent.keyboard('{Enter}{ArrowDown}')
    expect(current()).toBe(option('Net 60'))
    await userEvent.keyboard('{ArrowDown}')
    expect(current()).toBe(option('Net 60'))
    await userEvent.keyboard('{Home}')
    expect(current()).toBe(option('Due on receipt'))
    await userEvent.keyboard('{ArrowUp}')
    expect(current()).toBe(option('Due on receipt'))
    await userEvent.keyboard('{End}{ArrowUp}')
    expect(current()).toBe(option('Net 30'))
    await userEvent.keyboard('{ArrowUp}{Enter}')
    expect(onChange).toHaveBeenCalledExactlyOnceWith(15)
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('reports nothing when the chosen option is chosen again', async () => {
    const onChange = vi.fn()
    render(<Held label="Terms" start={30} options={TERMS} onChange={onChange} />)
    await userEvent.tab()
    await userEvent.keyboard('{Enter}{Enter}')
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('does not choose with the Enter that opened it, while that is still held down', async () => {
    render(<Held label="Terms" start={30} options={TERMS} />)
    fireEvent.keyDown(box(), { key: 'Enter' })
    fireEvent.keyDown(box(), { key: 'Enter', repeat: true })
    expect(screen.getByRole('listbox')).toBeInTheDocument()
  })

  it('keeps the old value on Escape and on Tab, and Tab moves on', async () => {
    const onChange = vi.fn()
    render(<Held label="Terms" start={30} options={TERMS} onChange={onChange} />)
    await userEvent.tab()
    await userEvent.keyboard('{Enter}{Home}{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(box()).toHaveFocus()
    expect(box()).toHaveTextContent('Net 30')

    await userEvent.keyboard('{Enter}{Home}')
    await userEvent.tab()
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('jumps to an option by its first letter, open or closed', async () => {
    render(<Held label="Terms" start={30} options={TERMS} />)
    await userEvent.tab()
    await userEvent.keyboard('d')
    expect(current()).toBe(option('Due on receipt'))
    await userEvent.keyboard('n')
    expect(current()).toBe(option(/Net 15/))
    await userEvent.keyboard('nn')
    expect(current()).toBe(option('Net 60'))
    await userEvent.keyboard('x')
    expect(current()).toBe(option('Net 60'))
  })

  it('closes on a press outside without letting it through, and on a second press on the value', async () => {
    const onClose = vi.fn()
    render(
      <Modal label="Sheet" onClose={onClose}>
        <Held label="Terms" start={30} options={TERMS} />
      </Modal>,
    )
    await userEvent.click(box())
    await userEvent.click(screen.getByRole('dialog').previousElementSibling as HTMLElement)
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    await userEvent.click(box())
    await userEvent.click(box())
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('does not let a press on an open value move the keyboard, as Safari would take it away and open the list again', async () => {
    render(<Held label="Terms" start={30} options={TERMS} />)
    expect(fireEvent.mouseDown(box())).toBe(true)
    await userEvent.click(box())
    expect(fireEvent.mouseDown(box())).toBe(false)
    fireEvent.click(box())
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('closes when the page scrolls', async () => {
    render(<Held label="Terms" start={30} options={TERMS} />)
    await userEvent.click(box())
    fireEvent.scroll(document)
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('does nothing for a disabled option or when it is switched off', async () => {
    const onChange = vi.fn()
    const { rerender } = render(<SelectField label="Terms" value={30} onChange={onChange} options={TERMS} />)
    await userEvent.click(box())
    expect(option('Net 45')).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(option('Net 45'))
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('listbox')).toBeInTheDocument()

    rerender(<SelectField label="Terms" value={30} onChange={onChange} options={TERMS} disabled />)
    expect(box()).toBeDisabled()
  })

  it('makes the option under the pointer the current one', async () => {
    render(<Held label="Terms" start={30} options={TERMS} />)
    await userEvent.click(box())
    await userEvent.hover(option('Net 60'))
    expect(current()).toBe(option('Net 60'))
  })

  it('reads out its problem or its hint', () => {
    const { rerender } = render(<SelectField label="Terms" value={null} onChange={() => {}} options={TERMS} hint="When it is due." />)
    expect(box()).toHaveAccessibleDescription('When it is due.')
    expect(box()).not.toHaveAttribute('aria-invalid')
    rerender(<SelectField label="Terms" value={null} onChange={() => {}} options={TERMS} hint="When it is due." problem="Choose the terms." />)
    expect(box()).toHaveAccessibleDescription('Choose the terms.')
    expect(box()).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toHaveTextContent('Choose the terms.')
  })

  it('takes the wide label', () => {
    render(<SelectField label="Payment terms" value={30} onChange={() => {}} options={TERMS} labelWidth="wide" />)
    expect(screen.getByText('Payment terms')).toHaveClass('md:w-[150px]')
  })
})

describe('SelectField with search', () => {
  it('finds "São" from "sao", and a word of the detail', async () => {
    const onChange = vi.fn()
    render(<Held label="City" start="at" options={PLACES} onChange={onChange} searchable />)
    await userEvent.click(box())
    expect(screen.getAllByRole('option')).toHaveLength(3)
    await userEvent.keyboard('sao')
    expect(box()).toHaveValue('sao')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(current()).toBe(option(/São Paulo/))

    await userEvent.clear(box())
    await userEvent.type(box(), 'PORTU')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    await userEvent.keyboard('{Enter}')
    expect(onChange).toHaveBeenCalledExactlyOnceWith('pt')
    expect(box()).toHaveValue('Lisboa')
  })

  it('opens when a person starts to type, and the first letter takes the place of the chosen label', async () => {
    render(<Held label="City" start="at" options={PLACES} searchable />)
    await userEvent.tab()
    expect(screen.queryByRole('listbox')).toBeNull()
    await userEvent.keyboard('l')
    expect(box()).toHaveValue('l')
    expect(screen.getAllByRole('option')).toHaveLength(2)
  })

  it('puts the chosen label back when the field is left without a choice', async () => {
    const onChange = vi.fn()
    render(<Held label="City" start="at" options={PLACES} onChange={onChange} searchable />)
    await userEvent.click(box())
    await userEvent.keyboard('sao')
    await userEvent.tab()
    expect(box()).toHaveValue('Austria')
    expect(onChange).not.toHaveBeenCalled()

    await userEvent.click(box())
    await userEvent.keyboard('sao{Escape}')
    expect(box()).toHaveValue('Austria')
    expect(box()).toHaveFocus()
    await userEvent.keyboard('sao')
    expect(box()).toHaveValue('sao')
  })

  it('closes by its arrow, also while a person types, and not by a press on the text', async () => {
    render(<Held label="City" start="at" options={PLACES} searchable />)
    await userEvent.click(box())
    await userEvent.keyboard('sao')
    expect(fireEvent.mouseDown(box())).toBe(true)
    await userEvent.click(box())
    expect(box()).toHaveValue('sao')
    expect(screen.getByRole('listbox')).toBeInTheDocument()

    const arrow = document.querySelector('.lucide-chevron-down') as Element
    await userEvent.click(arrow)
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(box()).toHaveValue('Austria')
    expect(box()).toHaveFocus()
    await userEvent.click(arrow)
    expect(screen.getAllByRole('option')).toHaveLength(3)
  })

  it('goes blank again when it is left and nothing was ever chosen', async () => {
    render(<Held label="City" start={null} options={PLACES} searchable placeholder="Choose a city" />)
    expect(screen.getByPlaceholderText('Choose a city')).toBe(box())
    await userEvent.click(box())
    await userEvent.keyboard('sao')
    await userEvent.tab()
    expect(box()).toHaveValue('')
  })

  it('says when nothing matches, and Enter then chooses nothing and sends no form', async () => {
    const onChange = vi.fn()
    const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault())
    const { rerender } = render(
      <form onSubmit={onSubmit}>
        <SelectField label="City" value={null} options={PLACES} onChange={onChange} searchable />
      </form>,
    )
    await userEvent.click(box())
    await userEvent.keyboard('zz')
    expect(screen.getByText('Nothing matches.')).toBeInTheDocument()
    expect(screen.queryByRole('option')).toBeNull()
    expect(box()).not.toHaveAttribute('aria-activedescendant')
    await userEvent.keyboard('{Enter}')
    expect(onChange).not.toHaveBeenCalled()
    expect(onSubmit).not.toHaveBeenCalled()

    rerender(
      <form onSubmit={onSubmit}>
        <SelectField label="City" value={null} options={PLACES} onChange={onChange} searchable noMatches="No such city." />
      </form>,
    )
    expect(screen.getByText('No such city.')).toBeInTheDocument()
  })

  it('leaves Space and the letters to the text', async () => {
    render(<Held label="City" start={null} options={PLACES} searchable />)
    await userEvent.click(box())
    await userEvent.keyboard('sao p')
    expect(box()).toHaveValue('sao p')
    expect(option(/São Paulo/)).toBeInTheDocument()
  })

  it('leaves Enter to an input method that is putting letters together', async () => {
    const onChange = vi.fn()
    render(<Held label="City" start={null} options={PLACES} onChange={onChange} searchable />)
    await userEvent.click(box())
    fireEvent.keyDown(box(), { key: 'Enter', isComposing: true })
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('listbox')).toBeInTheDocument()
  })

  it('stays open while the keyboard of a phone moves the page, and closes on a scroll after that', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    render(<Held label="City" start={null} options={PLACES} searchable />)
    await userEvent.click(box())
    fireEvent.scroll(document)
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    vi.setSystemTime(Date.now() + 1000)
    fireEvent.scroll(document)
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})
