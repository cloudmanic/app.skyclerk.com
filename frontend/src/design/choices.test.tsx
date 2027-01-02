//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { WIDE } from '../lib/useMedia'
import { RadioGroup, Toggle, type RadioGroupProps, type RadioOption } from './choices'

/** Makes the window as wide as a computer's, or as narrow as a phone's. */
function setWindow(isWide: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: isWide && query === WIDE, media: query, addEventListener() {}, removeEventListener() {} })),
  )
}

describe('Toggle', () => {
  /** Holds the switch the way a screen does. */
  function Held({ onChange }: { onChange: (checked: boolean) => void }) {
    const [on, setOn] = useState(false)
    return (
      <Toggle
        label="Email me at 80%"
        detail="Once for each budget"
        checked={on}
        onChange={(next) => {
          setOn(next)
          onChange(next)
        }}
      />
    )
  }

  it('is a switch named by its label and described by its detail', () => {
    render(<Toggle label="Email me at 80%" detail="Once for each budget" checked onChange={() => {}} />)
    const toggle = screen.getByRole('switch', { name: 'Email me at 80%' })
    expect(toggle).toBeChecked()
    expect(toggle).toHaveAccessibleDescription('Once for each budget')
  })

  it('reports a click anywhere on the row, and Space', async () => {
    const onChange = vi.fn()
    render(<Held onChange={onChange} />)
    await userEvent.click(screen.getByText('Once for each budget'))
    expect(onChange).toHaveBeenLastCalledWith(true)
    expect(screen.getByRole('switch')).toBeChecked()
    expect(screen.getByRole('switch')).toHaveFocus()
    await userEvent.keyboard(' ')
    expect(onChange).toHaveBeenLastCalledWith(false)
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('shows what the screen says, not what was pressed', async () => {
    render(<Toggle label="Email me" checked={false} onChange={() => {}} />)
    await userEvent.click(screen.getByRole('switch'))
    expect(screen.getByRole('switch')).not.toBeChecked()
  })

  it('says under it why it could not be changed', () => {
    const { rerender } = render(<Toggle label="This is a client" detail="You do work for them." checked onChange={() => {}} problem="This client has 2 projects." />)
    const toggle = screen.getByRole('switch', { name: 'This is a client' })
    expect(screen.getByRole('alert')).toHaveTextContent('This client has 2 projects.')
    expect(toggle).toHaveAttribute('aria-invalid', 'true')
    expect(toggle).toHaveAccessibleDescription('You do work for them. This client has 2 projects.')
    rerender(<Toggle label="This is a client" checked onChange={() => {}} problem="" />)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('switch')).not.toHaveAttribute('aria-invalid')
  })

  it('keeps its name for screen readers when it is bare, and works by the label beside it', async () => {
    const onChange = vi.fn()
    render(
      <>
        <label htmlFor="gets">Invoices</label>
        <Toggle bare id="gets" label="Gets invoices" checked={false} onChange={onChange} />
      </>,
    )
    expect(screen.getByRole('switch', { name: 'Gets invoices' })).not.toBeChecked()
    expect(screen.queryByText('Gets invoices')).toBeNull()
    await userEvent.click(screen.getByText('Invoices'))
    expect(onChange).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('reports nothing when it is disabled', async () => {
    const onChange = vi.fn()
    render(<Toggle label="Email me" checked={false} onChange={onChange} disabled />)
    await userEvent.click(screen.getByText('Email me'))
    expect(screen.getByRole('switch')).toBeDisabled()
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('RadioGroup', () => {
  const RATES: RadioOption<'project' | 'task' | 'person'>[] = [
    { value: 'project', label: 'One rate', detail: 'Every hour costs the same' },
    { value: 'task', label: 'A rate for each task', detail: 'Design and meetings differ' },
    { value: 'person', label: 'A rate for each person' },
  ]

  /** Holds the choice the way a screen does. */
  function Held({ onChange, ...rest }: Partial<RadioGroupProps<'project' | 'task' | 'person'>>) {
    const [value, setValue] = useState<'project' | 'task' | 'person' | null>('project')
    return (
      <RadioGroup
        label="Rate"
        options={RATES}
        {...rest}
        value={value}
        onChange={(next) => {
          setValue(next)
          onChange?.(next)
        }}
      />
    )
  }

  it('is a named group of radio buttons', () => {
    render(<Held />)
    expect(screen.getByRole('group', { name: 'Rate' })).toBeInTheDocument()
    expect(screen.getAllByRole('radio')).toHaveLength(3)
    expect(screen.getByRole('radio', { name: 'One rate' })).toBeChecked()
  })

  it('gives each detail to its own answer', () => {
    render(<Held />)
    expect(screen.getByRole('radio', { name: 'One rate' })).toHaveAccessibleDescription('Every hour costs the same')
    expect(screen.getByRole('radio', { name: 'A rate for each task' })).toHaveAccessibleDescription('Design and meetings differ')
    expect(screen.getByRole('radio', { name: 'A rate for each person' })).toHaveAccessibleDescription('')
  })

  it('chooses by a click anywhere on an answer', async () => {
    const onChange = vi.fn()
    render(<Held onChange={onChange} />)
    await userEvent.click(screen.getByText('Design and meetings differ'))
    expect(onChange).toHaveBeenCalledExactlyOnceWith('task')
    expect(screen.getByRole('radio', { name: 'A rate for each task' })).toBeChecked()
  })

  it('moves with the arrows', async () => {
    const onChange = vi.fn()
    render(<Held onChange={onChange} />)
    await userEvent.tab()
    expect(screen.getByRole('radio', { name: 'One rate' })).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}')
    expect(onChange).toHaveBeenLastCalledWith('task')
    expect(screen.getByRole('radio', { name: 'A rate for each task' })).toHaveFocus()
    await userEvent.keyboard('{ArrowUp}')
    expect(onChange).toHaveBeenLastCalledWith('project')
  })

  it('chooses nothing by itself, and not a disabled answer', async () => {
    const onChange = vi.fn()
    render(<RadioGroup label="Rate" value={null} onChange={onChange} options={[RATES[0], { ...RATES[1], disabled: true }]} />)
    for (const radio of screen.getAllByRole('radio')) expect(radio).not.toBeChecked()
    await userEvent.click(screen.getByText('A rate for each task'))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('keeps two groups on one screen apart', async () => {
    render(
      <>
        <Held label="First" />
        <Held label="Second" />
      </>,
    )
    await userEvent.click(screen.getAllByRole('radio', { name: 'A rate for each task' })[1])
    expect(screen.getAllByRole('radio', { name: 'One rate' })[0]).toBeChecked()
  })

  it('announces a problem and ties it to the group', () => {
    render(<RadioGroup label="Rate" value={null} onChange={() => {}} options={RATES} problem="Choose one." />)
    expect(screen.getByRole('alert')).toHaveTextContent('Choose one.')
    expect(screen.getByRole('group')).toHaveAccessibleDescription('Choose one.')
  })

  it('draws what belongs to an answer under it, outside of its label', () => {
    render(<Held options={[{ ...RATES[0], below: <input aria-label="Amount" /> }, ...RATES.slice(1)]} />)
    expect(screen.getByRole('textbox', { name: 'Amount' })).toBeInTheDocument()
    // Inside the label, a press on the field would also choose the answer.
    expect(screen.getByRole('textbox', { name: 'Amount' }).closest('label')).toBeNull()
    expect(screen.getByRole('radio', { name: 'One rate' })).toBeInTheDocument()
  })

  it('draws cards as columns on a wide window, with the chosen label marked', () => {
    setWindow(true)
    const { container } = render(<Held look="cards" />)
    expect(container.querySelector('.grid')).toHaveStyle({ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' })
    expect(screen.getByText('One rate').parentElement).toHaveClass('text-on-sun')
    expect(screen.getByText('A rate for each task').parentElement).toHaveClass('text-ink')
    expect(screen.getByRole('radio', { name: 'One rate' })).toHaveAccessibleDescription('Every hour costs the same')
  })

  it('draws cards as rows on a narrow window, and rows as rows on a wide one', () => {
    setWindow(false)
    const narrow = render(<Held look="cards" />)
    expect(narrow.container.querySelector('.grid')).toBeNull()
    expect(screen.getAllByRole('radio')).toHaveLength(3)
    narrow.unmount()
    setWindow(true)
    expect(render(<Held />).container.querySelector('.grid')).toBeNull()
  })
})
