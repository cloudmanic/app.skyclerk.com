//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef, useState, type ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { toDayString } from '../lib/dates'
import { CheckboxRow, CheckMark, DateField, FieldRow, FigureField, NoteField, PickerRow, SearchField, TextField, type TextKind } from './fields'

/** Holds the value of a field the way a screen does, and reports every change. */
function Held({ start = '', onChange, children }: { start?: string; onChange?: (value: string) => void; children: (value: string, set: (value: string) => void) => ReactNode }) {
  const [value, setValue] = useState(start)
  return (
    <>
      {children(value, (next) => {
        setValue(next)
        onChange?.(next)
      })}
    </>
  )
}

describe('FieldRow', () => {
  it('ties its label to the control', () => {
    render(
      <FieldRow label="Company" htmlFor="company">
        <input id="company" />
      </FieldRow>,
    )
    expect(screen.getByLabelText('Company')).toBe(screen.getByRole('textbox'))
  })

  it('shows a quiet line of help', () => {
    render(
      <FieldRow label="Company" hint="As it should appear on invoices.">
        <input />
      </FieldRow>,
    )
    expect(screen.getByText('As it should appear on invoices.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('announces what is wrong, in place of the help', () => {
    render(
      <FieldRow label="Company" hint="As it should appear on invoices." problem="The name field is required.">
        <input />
      </FieldRow>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('The name field is required.')
    expect(screen.queryByText('As it should appear on invoices.')).toBeNull()
  })

  it.each([null, undefined, ''])('announces nothing for the problem %j', (problem) => {
    render(
      <FieldRow label="Company" problem={problem}>
        <input />
      </FieldRow>,
    )
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('FieldRow with a label width', () => {
  /** Returns the classes of the label and of the line under the field. */
  function drawn(labelWidth?: 'regular' | 'wide', problem?: string) {
    const { container, unmount } = render(
      <FieldRow label="Payment terms" hint="From the invoice date." problem={problem} labelWidth={labelWidth}>
        Net 30
      </FieldRow>,
    )
    const classes = { label: container.querySelector('label')?.className, note: container.querySelector('p')?.className }
    unmount()
    return classes
  }

  it('lines the hint and the problem up with the value at both widths', () => {
    // 86px of label and the gap of 10px make 96px, which is `pl-24`. Wide is 120 + 10 and 150 + 10.
    expect(drawn().label).toContain('w-[86px]')
    expect(drawn().note).toContain('pl-24')
    for (const problem of [undefined, 'Choose the terms.']) {
      expect(drawn('wide', problem).label).toContain('w-[120px] md:w-[150px]')
      expect(drawn('wide', problem).note).toContain('pl-[130px] md:pl-40')
    }
  })

  it('changes nothing for a field that does not ask for a width', () => {
    expect(drawn()).toEqual(drawn('regular'))
    expect(drawn().label).not.toContain('120px')
  })

  it('is passed on by every field', () => {
    render(
      <>
        <TextField label="Text" value="" onChange={() => {}} labelWidth="wide" />
        <NoteField label="Note" value="" onChange={() => {}} labelWidth="wide" />
        <PickerRow label="Picker" onClick={() => {}} labelWidth="wide" />
        <DateField label="Day" value="2026-12-30" onChange={() => {}} labelWidth="wide" />
      </>,
    )
    for (const label of ['Text', 'Note', 'Picker', 'Day']) expect(screen.getByText(label)).toHaveClass('md:w-[150px]')
  })

  it('gives the line under the field an id when the control needs one', () => {
    render(
      <FieldRow label="Terms" htmlFor="terms" hint="From the invoice date." noteId="terms-note">
        <input id="terms" aria-describedby="terms-note" />
      </FieldRow>,
    )
    expect(screen.getByRole('textbox')).toHaveAccessibleDescription('From the invoice date.')
  })
})

describe('TextField', () => {
  it('is a labelled text box that reports what is typed', async () => {
    const onChange = vi.fn()
    render(<Held onChange={onChange}>{(value, set) => <TextField label="Company" value={value} onChange={set} />}</Held>)
    const input = screen.getByLabelText('Company')
    await userEvent.type(input, 'Acme')
    expect(input).toHaveValue('Acme')
    expect(onChange).toHaveBeenLastCalledWith('Acme')
    expect(onChange).toHaveBeenCalledTimes(4)
  })

  it('reads out its help, or what is wrong, with the field', () => {
    const { rerender } = render(<TextField label="Company" value="" onChange={() => {}} />)
    expect(screen.getByLabelText('Company')).not.toHaveAttribute('aria-describedby')
    rerender(<TextField label="Company" value="" onChange={() => {}} hint="As it should appear on invoices." />)
    expect(screen.getByLabelText('Company')).toHaveAccessibleDescription('As it should appear on invoices.')
    rerender(<TextField label="Company" value="" onChange={() => {}} problem="The name field is required." />)
    expect(screen.getByLabelText('Company')).toHaveAccessibleDescription('The name field is required.')
  })

  it.each<[TextKind, string, string | null]>([
    ['text', 'text', null],
    ['name', 'text', null],
    ['email', 'email', 'email'],
    ['password', 'password', 'current-password'],
    ['new-password', 'password', 'new-password'],
    ['number', 'text', null],
    ['tel', 'tel', 'tel'],
    ['url', 'url', null],
  ])('a %s field is an input of type %s with autofill %s', (kind, type, autoComplete) => {
    render(<TextField label="Field" kind={kind} value="" onChange={() => {}} />)
    const input = screen.getByLabelText('Field')
    expect(input).toHaveAttribute('type', type)
    if (autoComplete) expect(input).toHaveAttribute('autocomplete', autoComplete)
    else expect(input).not.toHaveAttribute('autocomplete')
  })

  it('asks a phone for the number keys on a number field', () => {
    render(<TextField label="Zip" kind="number" value="" onChange={() => {}} />)
    expect(screen.getByLabelText('Zip')).toHaveAttribute('inputmode', 'numeric')
  })

  it('does not let the browser correct or capitalise an email, and capitalises the words of a name', () => {
    const { rerender } = render(<TextField label="Field" kind="email" value="" onChange={() => {}} />)
    expect(screen.getByLabelText('Field')).toHaveAttribute('autocapitalize', 'none')
    expect(screen.getByLabelText('Field')).toHaveAttribute('spellcheck', 'false')
    rerender(<TextField label="Field" kind="name" value="" onChange={() => {}} />)
    expect(screen.getByLabelText('Field')).toHaveAttribute('autocapitalize', 'words')
    rerender(<TextField label="Field" value="" onChange={() => {}} />)
    expect(screen.getByLabelText('Field')).not.toHaveAttribute('autocapitalize')
    expect(screen.getByLabelText('Field')).not.toHaveAttribute('spellcheck')
  })

  it('hides a password until the eye is pressed, and hides it again on a second press', async () => {
    render(<Held start="secret-1">{(value, set) => <TextField label="Password" kind="password" value={value} onChange={set} />}</Held>)
    const input = screen.getByLabelText('Password')
    expect(input).toHaveAttribute('type', 'password')

    const eye = screen.getByRole('button', { name: 'Show password' })
    expect(eye).toHaveAttribute('aria-pressed', 'false')
    expect(eye).toHaveAttribute('type', 'button')
    await userEvent.click(eye)
    expect(input).toHaveAttribute('type', 'text')
    expect(input).toHaveValue('secret-1')

    const eyeOff = screen.getByRole('button', { name: 'Hide password' })
    expect(eyeOff).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(eyeOff)
    expect(input).toHaveAttribute('type', 'password')
  })

  it('has an eye on a new password too, and on nothing else', () => {
    const { rerender } = render(<TextField label="New password" kind="new-password" value="" onChange={() => {}} />)
    expect(screen.getByRole('button', { name: 'Show password' })).toBeInTheDocument()
    rerender(<TextField label="Email" kind="email" value="" onChange={() => {}} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('marks the field and announces what is wrong with it', () => {
    const { rerender } = render(<TextField label="Email" kind="email" value="x" onChange={() => {}} problem="That is not an email address." />)
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toHaveTextContent('That is not an email address.')
    rerender(<TextField label="Email" kind="email" value="x" onChange={() => {}} problem={null} hint="We never share it." />)
    expect(screen.getByLabelText('Email')).not.toHaveAttribute('aria-invalid')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('We never share it.')).toBeInTheDocument()
  })

  it('is named by its label without showing it when it is bare', async () => {
    const onChange = vi.fn()
    const ref = createRef<HTMLInputElement>()
    render(<Held onChange={onChange}>{(value, set) => <TextField ref={ref} bare label="First name" kind="name" value={value} onChange={set} className="flex-1" />}</Held>)
    const input = screen.getByRole('textbox', { name: 'First name' })
    expect(ref.current).toBe(input)
    expect(input).toHaveAttribute('placeholder', 'First name')
    expect(screen.queryByText('First name')).toBeNull()
    expect(input.parentElement).toHaveClass('flex-1')
    await userEvent.type(input, 'Leo')
    expect(onChange).toHaveBeenLastCalledWith('Leo')
  })

  it('shows what is wrong under a bare field, in place of its hint', () => {
    const { rerender } = render(<TextField bare label="Email" kind="email" value="x" onChange={() => {}} hint="For invoices." />)
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('For invoices.')
    rerender(<TextField bare label="Email" kind="email" value="x" onChange={() => {}} hint="For invoices." problem="This email address does not look right." />)
    expect(screen.getByRole('alert')).toHaveTextContent('This email address does not look right.')
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('This email address does not look right.')
    expect(screen.queryByText('For invoices.')).toBeNull()
  })

  it('uses the id it is given, and passes on what an input takes', () => {
    render(<TextField label="Company" id="company-name" value="" onChange={() => {}} placeholder="Acme Inc." maxLength={50} data-testid="company" disabled />)
    const input = screen.getByTestId('company')
    expect(input).toBe(screen.getByLabelText('Company'))
    expect(input).toHaveAttribute('id', 'company-name')
    expect(input).toHaveAttribute('placeholder', 'Acme Inc.')
    expect(input).toHaveAttribute('maxlength', '50')
    expect(input).toBeDisabled()
  })

  it('gives two fields ids of their own', () => {
    render(
      <>
        <TextField label="First name" value="" onChange={() => {}} />
        <TextField label="Last name" value="" onChange={() => {}} />
      </>,
    )
    expect(screen.getByLabelText('First name').id).not.toBe(screen.getByLabelText('Last name').id)
  })

  it('takes the keyboard when asked', () => {
    render(<TextField label="Company" value="" onChange={() => {}} autoFocus />)
    expect(screen.getByLabelText('Company')).toHaveFocus()
  })
})

describe('NoteField', () => {
  it('is a text area labelled "Note" that reports what is typed, line breaks and all', async () => {
    const onChange = vi.fn()
    render(<Held onChange={onChange}>{(value, set) => <NoteField value={value} onChange={set} placeholder="What was it for?" />}</Held>)
    const area = screen.getByLabelText('Note')
    expect(area.tagName).toBe('TEXTAREA')
    expect(area).toHaveAttribute('placeholder', 'What was it for?')
    await userEvent.type(area, 'Line one{Enter}Line two')
    expect(area).toHaveValue('Line one\nLine two')
    expect(onChange).toHaveBeenLastCalledWith('Line one\nLine two')
  })

  it('takes another label, a limit and a problem', () => {
    render(<NoteField label="Message" value="Hello" onChange={() => {}} maxLength={500} problem="Too long." />)
    expect(screen.getByLabelText('Message')).toHaveAttribute('maxlength', '500')
    expect(screen.getByRole('alert')).toHaveTextContent('Too long.')
  })

  it('ties what is wrong to the text area, and can be switched off', () => {
    const { rerender } = render(<NoteField value="" onChange={() => {}} problem="These notes are too long." />)
    expect(screen.getByLabelText('Note')).toBeInvalid()
    expect(screen.getByLabelText('Note')).toHaveAccessibleDescription('These notes are too long.')
    rerender(<NoteField value="" onChange={() => {}} disabled />)
    expect(screen.getByLabelText('Note')).toBeDisabled()
  })

  it('grows with what is typed, up to a limit', () => {
    let contentHeight = 48
    vi.spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get').mockImplementation(() => contentHeight)
    const { rerender } = render(<NoteField value="one line" onChange={() => {}} />)
    const area = screen.getByLabelText('Note')
    expect(area.style.height).toBe('48px')

    contentHeight = 120
    rerender(<NoteField value={'one\ntwo\nthree\nfour'} onChange={() => {}} />)
    expect(area.style.height).toBe('120px')

    contentHeight = 900
    rerender(<NoteField value={'many\n'.repeat(40)} onChange={() => {}} />)
    expect(area.style.height).toBe('220px')
  })
})

describe('SearchField', () => {
  it('is a search box named by its placeholder', () => {
    render(<SearchField value="" onChange={() => {}} />)
    expect(screen.getByRole('search')).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveAttribute('placeholder', 'Search')
  })

  it('is named by its label when it has one', () => {
    render(<SearchField value="" onChange={() => {}} placeholder="Search or add new" label="Find a contact" />)
    expect(screen.getByRole('searchbox', { name: 'Find a contact' })).toHaveAttribute('placeholder', 'Search or add new')
  })

  it('reports what is typed', async () => {
    const onChange = vi.fn()
    render(<Held onChange={onChange}>{(value, set) => <SearchField value={value} onChange={set} />}</Held>)
    await userEvent.type(screen.getByRole('searchbox'), 'acme')
    expect(onChange).toHaveBeenLastCalledWith('acme')
    expect(screen.getByRole('searchbox')).toHaveValue('acme')
  })

  it('searches when Enter is pressed, without leaving the page', async () => {
    const onSubmit = vi.fn()
    render(<Held start="acme">{(value, set) => <SearchField value={value} onChange={set} onSubmit={onSubmit} />}</Held>)
    await userEvent.type(screen.getByRole('searchbox'), '{Enter}')
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('searchbox')).toHaveValue('acme')
  })

  it('does not break on Enter when nothing listens for it', async () => {
    render(<Held start="acme">{(value, set) => <SearchField value={value} onChange={set} />}</Held>)
    await userEvent.type(screen.getByRole('searchbox'), '{Enter}')
    expect(screen.getByRole('searchbox')).toHaveValue('acme')
  })

  it('offers to clear only when there is something to clear', () => {
    const { rerender } = render(<SearchField value="" onChange={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull()
    rerender(<SearchField value="a" onChange={() => {}} />)
    expect(screen.getByRole('button', { name: 'Clear search' })).toBeInTheDocument()
  })

  it('empties the field and searches again when cleared', async () => {
    const onChange = vi.fn()
    const onSubmit = vi.fn()
    render(
      <Held start="acme" onChange={onChange}>
        {(value, set) => <SearchField value={value} onChange={set} onSubmit={onSubmit} />}
      </Held>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(onChange).toHaveBeenCalledWith('')
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('searchbox')).toHaveValue('')
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull()
    expect(screen.getByRole('searchbox')).toHaveFocus()
  })

  it('takes the keyboard when asked', () => {
    render(<SearchField value="" onChange={() => {}} autoFocus />)
    expect(screen.getByRole('searchbox')).toHaveFocus()
  })
})

describe('FigureField', () => {
  it('is a text box named "Amount" that reports what is typed', async () => {
    const onChange = vi.fn()
    render(<Held onChange={onChange}>{(value, set) => <FigureField value={value} onChange={set} symbol="$" />}</Held>)
    const input = screen.getByRole('textbox', { name: 'Amount' })
    expect(input).toHaveAttribute('inputmode', 'decimal')
    expect(input).toHaveAttribute('placeholder', '0.00')
    expect(input).toHaveAttribute('autocomplete', 'off')
    await userEvent.type(input, '1,234.56')
    expect(input).toHaveValue('1,234.56')
    expect(onChange).toHaveBeenLastCalledWith('1,234.56')
  })

  it('draws the currency symbol in front, for the eye only', () => {
    render(<FigureField value="" onChange={() => {}} symbol="€" />)
    expect(screen.getByText('€')).toHaveAttribute('aria-hidden', 'true')
  })

  it('takes another name', () => {
    render(<FigureField label="Refund" value="" onChange={() => {}} symbol="$" />)
    expect(screen.getByRole('textbox', { name: 'Refund' })).toBeInTheDocument()
  })

  it('marks the field and announces what is wrong with it', () => {
    const { rerender } = render(<FigureField value="abc" onChange={() => {}} symbol="$" problem="Enter an amount." />)
    expect(screen.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toHaveTextContent('Enter an amount.')
    rerender(<FigureField value="5" onChange={() => {}} symbol="$" />)
    expect(screen.getByRole('textbox')).not.toHaveAttribute('aria-invalid')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('puts words after the digits, which also describe the field', async () => {
    const onChange = vi.fn()
    render(<Held start="95.00" onChange={onChange}>{(value, set) => <FigureField value={value} onChange={set} symbol="$" suffix="an hour" problem={value === '95.00x' ? 'Type an amount.' : null} />}</Held>)
    const input = screen.getByRole('textbox')
    expect(input).toHaveAccessibleDescription('an hour')
    await userEvent.type(input, 'x')
    expect(onChange).toHaveBeenLastCalledWith('95.00x')
    expect(input).toHaveAccessibleDescription('an hour Type an amount.')
    // The unseen copy gives the field the width of its text.
    expect(screen.getByText('95.00x')).toHaveAttribute('aria-hidden', 'true')
  })

  it('takes the keyboard when asked', () => {
    render(<FigureField value="" onChange={() => {}} symbol="$" autoFocus />)
    expect(screen.getByRole('textbox')).toHaveFocus()
  })

  it('shrinks the digits as more are typed, down to a size that can still be read', () => {
    /** Returns the share of the field's width one character may take, read from the size rule. */
    const share = (value: string) => {
      const { container, unmount } = render(<FigureField value={value} onChange={() => {}} symbol="$" flow="out" />)
      const size = (container.querySelector('label') as HTMLElement).style.fontSize
      unmount()
      expect(size.startsWith('clamp(28px')).toBe(true)
      expect(size.endsWith('60px)')).toBe(true)
      // The rule is written as a division, and some engines hand it back already worked out.
      const divided = /\/ ?([\d.]+)\)/.exec(size)
      const worked = /([\d.]+)cqw/.exec(size)
      return divided ? 100 / Number(divided[1]) : Number(worked?.[1])
    }
    expect(share('')).toBeGreaterThan(0)
    expect(share('')).toBe(share('1234'))
    expect(share('123456789')).toBeLessThan(share('1234'))
    expect(share('1234567890123')).toBeLessThan(share('123456789'))
  })
})

describe('PickerRow', () => {
  it('names the row by its label and its chosen value, and opens the picker', async () => {
    const onClick = vi.fn()
    render(<PickerRow label="Category" value="Supplies" onClick={onClick} />)
    const row = screen.getByRole('button', { name: 'Category: Supplies' })
    expect(row).toHaveTextContent('Supplies')
    await userEvent.click(row)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('has room for a line of help, which a problem takes the place of', () => {
    const { rerender } = render(<PickerRow id="zone" label="Time zone" value="Denver" hint="Taken from this browser." onClick={() => {}} />)
    const row = screen.getByRole('button', { name: 'Time zone: Denver' })
    expect(row).toHaveAttribute('id', 'zone')
    expect(row).toHaveAccessibleDescription('Taken from this browser.')
    rerender(<PickerRow id="zone" label="Time zone" value="Denver" hint="Taken from this browser." problem="Choose a time zone from the list." onClick={() => {}} />)
    expect(row).toHaveAccessibleDescription('Choose a time zone from the list.')
  })

  it.each([undefined, null, ''])('shows "Choose" when the value is %j', (value) => {
    render(<PickerRow label="Category" value={value} onClick={() => {}} />)
    expect(screen.getByRole('button', { name: 'Category: Choose' })).toHaveTextContent('Choose')
  })

  it('shows the placeholder it is given', () => {
    render(<PickerRow label="Contact" placeholder="Who was it?" onClick={() => {}} />)
    expect(screen.getByRole('button', { name: 'Contact: Who was it?' })).toBeInTheDocument()
  })

  it('reads out a value that is drawn, not written, instead of saying "Choose"', () => {
    render(<PickerRow label="Contact" value={<b>Hilltop Bakery</b>} onClick={() => {}} />)
    const row = screen.getByRole('button', { name: /Hilltop Bakery/ })
    expect(row).toHaveAccessibleName(/Contact/)
    expect(row).not.toHaveAccessibleName(/Choose/)
  })

  it('reads out a value that is a number', () => {
    render(<PickerRow label="Year" value={2026} onClick={() => {}} />)
    expect(screen.getByRole('button', { name: 'Year: 2026' })).toBeInTheDocument()
  })

  it('draws what it is given in front of a chosen value only', () => {
    const { rerender } = render(<PickerRow label="Contact" value="Hilltop Bakery" leading={<i data-testid="avatar" />} onClick={() => {}} />)
    expect(screen.getByTestId('avatar')).toBeInTheDocument()
    rerender(<PickerRow label="Contact" leading={<i data-testid="avatar" />} onClick={() => {}} />)
    expect(screen.queryByTestId('avatar')).toBeNull()
  })

  it('cannot be opened when disabled', async () => {
    const onClick = vi.fn()
    render(<PickerRow label="Category" value="Supplies" onClick={onClick} disabled />)
    await userEvent.click(screen.getByRole('button'))
    expect(onClick).not.toHaveBeenCalled()
    expect(screen.getByRole('button')).toBeDisabled()
  })

  it('announces what is wrong with it', () => {
    render(<PickerRow label="Category" onClick={() => {}} problem="Category name is required." />)
    expect(screen.getByRole('alert')).toHaveTextContent('Category name is required.')
  })

  it('can be found by a form that looks for what is wrong', () => {
    const { rerender } = render(<PickerRow label="Client" value="" onClick={() => {}} problem="Choose a client." />)
    expect(screen.getByRole('button')).toHaveAttribute('data-invalid', 'true')
    rerender(<PickerRow label="Client" value="Acme" onClick={() => {}} />)
    expect(screen.getByRole('button')).not.toHaveAttribute('data-invalid')
  })

  it('does not submit the form it is in', async () => {
    const onSubmit = vi.fn()
    render(
      <form onSubmit={onSubmit}>
        <PickerRow label="Category" onClick={() => {}} />
      </form>,
    )
    await userEvent.click(screen.getByRole('button'))
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

describe('DateField', () => {
  it('is a date input labelled "Date" that shows the day in words', () => {
    render(<DateField value="2026-12-23" onChange={() => {}} />)
    const input = screen.getByLabelText('Date')
    expect(input).toHaveAttribute('type', 'date')
    expect(input).toHaveValue('2026-12-23')
    expect(screen.getByText('Wed, Dec 23, 2026')).toBeInTheDocument()
  })

  it.each(['', 'not a day'])('asks for a date when the value is %j', (value) => {
    render(<DateField value={value} onChange={() => {}} />)
    expect(screen.getByText('Choose a date')).toBeInTheDocument()
  })

  it('reports the day that is picked', () => {
    const onChange = vi.fn()
    render(<Held start="2026-12-23" onChange={onChange}>{(value, set) => <DateField value={value} onChange={set} />}</Held>)
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-24' } })
    expect(onChange).toHaveBeenCalledWith('2026-12-24')
    expect(screen.getByText('Thu, Dec 24, 2026')).toBeInTheDocument()
  })

  it('goes to today when the day is cleared, because an entry needs a date', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 29, 9))
    const onChange = vi.fn()
    render(<DateField value="2026-12-23" onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '' } })
    expect(onChange).toHaveBeenCalledWith('2026-12-29')
    expect(onChange).toHaveBeenCalledWith(toDayString(new Date()))
  })

  it('can be left blank, with words of its own, and cleared again', async () => {
    const onChange = vi.fn()
    render(<Held start="2026-12-23" onChange={onChange}>{(value, set) => <DateField label="Starts" value={value} onChange={set} canBeBlank placeholder="Not set" />}</Held>)
    await userEvent.click(screen.getByRole('button', { name: 'Clear Starts' }))
    expect(onChange).toHaveBeenLastCalledWith('')
    expect(screen.getByText('Not set')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear Starts' })).toBeNull()
    expect(screen.getByLabelText('Starts')).toHaveFocus()
    fireEvent.change(screen.getByLabelText('Starts'), { target: { value: '2026-12-24' } })
    fireEvent.change(screen.getByLabelText('Starts'), { target: { value: '' } })
    expect(onChange).toHaveBeenLastCalledWith('')
  })

  it('ties its help and its problem to the field', () => {
    const { rerender } = render(<DateField value="" onChange={() => {}} hint="For your own planning." />)
    expect(screen.getByLabelText('Date')).toHaveAccessibleDescription('For your own planning.')
    rerender(<DateField value="" onChange={() => {}} hint="For your own planning." problem="Choose a day." />)
    expect(screen.getByLabelText('Date')).toBeInvalid()
    expect(screen.getByLabelText('Date')).toHaveAccessibleDescription('Choose a day.')
  })

  it('cannot be changed or cleared when disabled', () => {
    render(<DateField value="2026-12-23" onChange={() => {}} canBeBlank disabled />)
    expect(screen.getByLabelText('Date')).toBeDisabled()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('takes another label, the first and last day allowed, and a problem', () => {
    render(<DateField label="From" value="2026-12-23" onChange={() => {}} min="2026-01-01" max="2026-12-31" problem="The date field is required." />)
    const input = screen.getByLabelText('From')
    expect(input).toHaveAttribute('min', '2026-01-01')
    expect(input).toHaveAttribute('max', '2026-12-31')
    expect(screen.getByRole('alert')).toHaveTextContent('The date field is required.')
  })

  it('opens the browser\'s calendar when the row is clicked', async () => {
    const showPicker = vi.fn()
    render(<DateField value="2026-12-23" onChange={() => {}} />)
    const input = screen.getByLabelText('Date') as HTMLInputElement
    input.showPicker = showPicker
    await userEvent.click(screen.getByText('Wed, Dec 23, 2026'))
    expect(showPicker).toHaveBeenCalled()
  })

  it('puts the keyboard in the field where the browser cannot open a calendar', async () => {
    render(<DateField value="2026-12-23" onChange={() => {}} />)
    const input = screen.getByLabelText('Date') as HTMLInputElement
    input.showPicker = () => {
      throw new DOMException('Not allowed here.', 'NotAllowedError')
    }
    await userEvent.click(screen.getByText('Wed, Dec 23, 2026'))
    expect(input).toHaveFocus()
  })
})

describe('CheckMark', () => {
  it('is a picture for the eye, ticked in pen when on', () => {
    const { container, rerender } = render(<CheckMark on={false} />)
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true')
    expect(container.querySelector('svg')).toBeNull()
    rerender(<CheckMark on />)
    expect(container.querySelector('svg')).not.toBeNull()
  })

  it('is round for a choice of one and square for a choice of several', () => {
    const square = render(<CheckMark on={false} />).container.firstElementChild as HTMLElement
    const round = render(<CheckMark on={false} round />).container.firstElementChild as HTMLElement
    expect(round.className).not.toBe(square.className)
  })
})

describe('CheckboxRow', () => {
  /** A checkbox row that keeps its own state, as a screen does. */
  function Row({ onChange, disabled, start = false }: { onChange?: (checked: boolean) => void; disabled?: boolean; start?: boolean }) {
    const [checked, setChecked] = useState(start)
    return (
      <CheckboxRow
        label="Email me a receipt"
        detail="Sent to the address on file."
        checked={checked}
        disabled={disabled}
        onChange={(next) => {
          setChecked(next)
          onChange?.(next)
        }}
      />
    )
  }

  it('is a checkbox named by its label, with a quiet second line', () => {
    render(<Row />)
    expect(screen.getByRole('checkbox', { name: /Email me a receipt/ })).not.toBeChecked()
    expect(screen.getByText('Sent to the address on file.')).toBeInTheDocument()
  })

  it('is ticked and unticked by a click anywhere on the row', async () => {
    const onChange = vi.fn()
    render(<Row onChange={onChange} />)
    await userEvent.click(screen.getByText('Email me a receipt'))
    expect(onChange).toHaveBeenLastCalledWith(true)
    expect(screen.getByRole('checkbox')).toBeChecked()
    await userEvent.click(screen.getByText('Sent to the address on file.'))
    expect(onChange).toHaveBeenLastCalledWith(false)
    expect(screen.getByRole('checkbox')).not.toBeChecked()
  })

  it('draws the pen tick only when checked', async () => {
    const { container } = render(<Row />)
    expect(container.querySelector('svg')).toBeNull()
    await userEvent.click(screen.getByRole('checkbox'))
    expect(container.querySelector('svg')).not.toBeNull()
  })

  it('can be ticked from the keyboard', async () => {
    const onChange = vi.fn()
    render(<Row onChange={onChange} />)
    await userEvent.tab()
    expect(screen.getByRole('checkbox')).toHaveFocus()
    await userEvent.keyboard(' ')
    expect(onChange).toHaveBeenCalledWith(true)
  })

  it('cannot be changed when disabled', async () => {
    const onChange = vi.fn()
    render(<Row onChange={onChange} disabled start />)
    await userEvent.click(screen.getByText('Email me a receipt'))
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('checkbox')).toBeChecked()
    expect(screen.getByRole('checkbox')).toBeDisabled()
  })
})
