//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef, useState, type FormEvent } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../test/render'
import { IconButton, LoadMore, Pill, pillClass, PillLink, TextButton, TextLink, WordTabs } from './buttons'

describe('a ref on a button', () => {
  it('reaches the button itself, so that a menu can hang on it', () => {
    const refs = [createRef<HTMLButtonElement>(), createRef<HTMLButtonElement>(), createRef<HTMLButtonElement>()]
    render(
      <>
        <Pill ref={refs[0]}>Actions</Pill>
        <IconButton ref={refs[1]} icon={<svg />} label="More" />
        <TextButton ref={refs[2]}>Change</TextButton>
      </>,
    )
    expect(refs.map((ref) => ref.current)).toEqual(['Actions', 'More', 'Change'].map((name) => screen.getByRole('button', { name })))
  })
})

describe('Pill', () => {
  it('is a button with its words that runs its action', async () => {
    const onClick = vi.fn()
    render(<Pill onClick={onClick}>Save entry</Pill>)
    const button = screen.getByRole('button', { name: 'Save entry' })
    await userEvent.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('does not submit a form unless it is made a submit button', async () => {
    const onSubmit = vi.fn((event: FormEvent) => event.preventDefault())
    render(
      <form onSubmit={onSubmit}>
        <Pill>Cancel</Pill>
        <Pill type="submit">Save</Pill>
      </form>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onSubmit).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('shows that it is working and stops a second click while busy', async () => {
    const onClick = vi.fn()
    render(
      <Pill busy onClick={onClick}>
        Save entry
      </Pill>,
    )
    const button = screen.getByRole('button')
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(within(button).getByRole('status', { name: 'Working' })).toBeInTheDocument()
    expect(button).not.toHaveTextContent('Save entry')
    await userEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('cannot be clicked when disabled', async () => {
    const onClick = vi.fn()
    render(
      <Pill disabled onClick={onClick}>
        Delete
      </Pill>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onClick).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Delete' })).not.toHaveAttribute('aria-busy', 'true')
  })

  it('draws its icon before the words, and leaves it out while busy', () => {
    const { rerender } = render(<Pill icon={<svg data-testid="icon" />}>Try again</Pill>)
    const button = screen.getByRole('button', { name: 'Try again' })
    expect(button.firstElementChild).toContainElement(screen.getByTestId('icon'))
    rerender(
      <Pill busy icon={<svg data-testid="icon" />}>
        Try again
      </Pill>,
    )
    expect(screen.queryByTestId('icon')).toBeNull()
  })

  it('passes on what a button takes, such as a test id and a label', () => {
    render(
      <Pill data-testid="save" aria-label="Save the entry" form="entry-form">
        Save
      </Pill>,
    )
    expect(screen.getByTestId('save')).toBe(screen.getByRole('button', { name: 'Save the entry' }))
    expect(screen.getByTestId('save')).toHaveAttribute('form', 'entry-form')
  })

  it('can be reached and pressed from the keyboard', async () => {
    const onClick = vi.fn()
    render(<Pill onClick={onClick}>Save</Pill>)
    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard(' ')
    expect(onClick).toHaveBeenCalledTimes(2)
  })
})

describe('pillClass', () => {
  it('fills the width for a big button and not for the others, unless told', () => {
    /** Says whether a pill of this look takes all the width it is offered. */
    const fills = (look: Parameters<typeof pillClass>[0]) => pillClass(look).split(' ').includes('w-full')
    expect(fills({ size: 'big' })).toBe(true)
    expect(fills({ size: 'regular' })).toBe(false)
    expect(fills({})).toBe(false)
    expect(fills({ size: 'big', fills: false })).toBe(false)
    expect(fills({ size: 'small', fills: true })).toBe(true)
  })

  it('gives each kind of button its own look', () => {
    const looks = (['main', 'plain', 'danger'] as const).map((variant) => pillClass({ variant }))
    expect(new Set(looks).size).toBe(3)
    expect(pillClass({})).toBe(pillClass({ variant: 'plain', size: 'regular' }))
  })

  it('gives each size its own look, for the main button and for the others', () => {
    for (const variant of ['main', 'plain'] as const) {
      const looks = (['big', 'regular', 'small'] as const).map((size) => pillClass({ variant, size, fills: false }))
      expect(new Set(looks).size).toBe(3)
    }
  })

  it('adds the classes it is given', () => {
    expect(pillClass({}, 'mt-4').endsWith(' mt-4')).toBe(true)
  })
})

describe('PillLink', () => {
  it('is a link that goes to another screen', async () => {
    const { user, location } = renderScreen(
      <PillLink to="/ledger?type=income" variant="main" icon={<svg data-testid="icon" />}>
        See the ledger
      </PillLink>,
    )
    const link = screen.getByRole('link', { name: 'See the ledger' })
    expect(link).toHaveAttribute('href', '/ledger?type=income')
    expect(link).toContainElement(screen.getByTestId('icon'))
    await user.click(link)
    expect(location()).toBe('/ledger?type=income')
  })
})

describe('IconButton', () => {
  it('is named by its label, since it has no words', async () => {
    const onClick = vi.fn()
    render(<IconButton label="Delete entry" icon={<svg data-testid="icon" />} onClick={onClick} />)
    const button = screen.getByRole('button', { name: 'Delete entry' })
    expect(button).toHaveAttribute('title', 'Delete entry')
    expect(button).toHaveAttribute('type', 'button')
    expect(button).toContainElement(screen.getByTestId('icon'))
    await userEvent.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it.each(['big', 'regular', 'small'] as const)('comes in the %s size', (size) => {
    render(<IconButton label="More" icon={<svg />} size={size} variant="danger" />)
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument()
  })

  it('cannot be clicked when disabled', async () => {
    const onClick = vi.fn()
    render(<IconButton label="Delete entry" icon={<svg />} onClick={onClick} disabled />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete entry' }))
    expect(onClick).not.toHaveBeenCalled()
  })
})

describe('TextButton', () => {
  it('runs its action and does not submit a form', async () => {
    const onClick = vi.fn()
    const onSubmit = vi.fn()
    render(
      <form onSubmit={onSubmit}>
        <TextButton onClick={onClick}>Forgot your password?</TextButton>
      </form>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Forgot your password?' }))
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('draws the pen arrow after the words only when asked, and keeps it out of the name', () => {
    const { container, rerender } = render(<TextButton>All reports</TextButton>)
    expect(container.querySelector('svg')).toBeNull()
    rerender(<TextButton arrow>All reports</TextButton>)
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('button', { name: 'All reports' })).toBeInTheDocument()
  })
})

describe('TextLink', () => {
  it('is a link that goes to another screen', async () => {
    const { user, location, container } = renderScreen(
      <TextLink to="/reports" arrow>
        All reports
      </TextLink>,
    )
    const link = screen.getByRole('link', { name: 'All reports' })
    expect(link).toHaveAttribute('href', '/reports')
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    await user.click(link)
    expect(location()).toBe('/reports')
  })

  it('has no arrow unless asked', () => {
    const { container } = renderScreen(<TextLink to="/reports">All reports</TextLink>)
    expect(container.querySelector('svg')).toBeNull()
  })
})

describe('WordTabs', () => {
  const segments = [
    { value: 'all', label: 'All' },
    { value: 'income', label: 'Income' },
    { value: 'expense', label: 'Expenses' },
  ]

  /** A row of tabs that keeps its own choice, as a screen does. */
  function Tabs({ onChange, look }: { onChange?: (value: string) => void; look?: 'marker' | 'loop' | 'big-loop' }) {
    const [value, setValue] = useState('all')
    return (
      <WordTabs
        label="Show"
        look={look}
        value={value}
        segments={segments}
        onChange={(next) => {
          setValue(next)
          onChange?.(next)
        }}
      />
    )
  }

  it('is a named row of tabs with one chosen', () => {
    render(<Tabs />)
    const row = screen.getByRole('tablist', { name: 'Show' })
    expect(within(row).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['All', 'Income', 'Expenses'])
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Income' })).toHaveAttribute('aria-selected', 'false')
  })

  it('chooses the word that is clicked', async () => {
    const onChange = vi.fn()
    render(<Tabs onChange={onChange} />)
    await userEvent.click(screen.getByRole('tab', { name: 'Expenses' }))
    expect(onChange).toHaveBeenCalledWith('expense')
    expect(screen.getByRole('tab', { name: 'Expenses' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'false')
  })

  it('does nothing when the chosen word is clicked again', async () => {
    const onChange = vi.fn()
    render(<Tabs onChange={onChange} />)
    await userEvent.click(screen.getByRole('tab', { name: 'All' }))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('is one stop for Tab, at the chosen word, and the arrow keys pass words without choosing them', async () => {
    const onChange = vi.fn()
    render(
      <>
        <Tabs onChange={onChange} />
        <button type="button">After</button>
      </>,
    )
    await userEvent.tab()
    expect(screen.getByRole('tab', { name: 'All' })).toHaveFocus()
    for (const [key, name] of Object.entries({ ArrowRight: 'Income', End: 'Expenses', ArrowLeft: 'Income', Home: 'All' })) {
      await userEvent.keyboard(`{${key}}`)
      expect(screen.getByRole('tab', { name })).toHaveFocus()
    }
    // Around the ends.
    await userEvent.keyboard('{ArrowLeft}')
    expect(screen.getByRole('tab', { name: 'Expenses' })).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}{ArrowDown}{Alt>}{ArrowLeft}{/Alt}')
    expect(screen.getByRole('tab', { name: 'All' })).toHaveFocus()
    expect(onChange).not.toHaveBeenCalled()
    await userEvent.keyboard('{ArrowLeft}{Enter}{ArrowLeft} ')
    expect(onChange.mock.calls.flat()).toEqual(['expense', 'income'])
    expect(screen.getByRole('tab', { name: 'Income' })).toHaveAttribute('aria-selected', 'true')
    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus()
  })

  it('can be reached from the keyboard while no word is chosen', async () => {
    const onChange = vi.fn()
    render(<WordTabs label="Show" value="none" segments={segments} onChange={onChange} />)
    await userEvent.tab()
    expect(screen.getByRole('tab', { name: 'All' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(onChange).toHaveBeenCalledWith('all')
  })

  it.each(['marker', 'loop', 'big-loop'] as const)('marks only the chosen word in the %s look', async (look) => {
    render(<Tabs look={look} />)
    /** Says whether a tab has the highlighter or the pen loop drawn on it. */
    const isMarked = (name: string) => screen.getByRole('tab', { name }).querySelector('[aria-hidden="true"]') !== null
    expect(isMarked('All')).toBe(true)
    expect(isMarked('Income')).toBe(false)
    await userEvent.click(screen.getByRole('tab', { name: 'Income' }))
    expect(isMarked('All')).toBe(false)
    expect(isMarked('Income')).toBe(true)
  })

  it('takes numbers as values', async () => {
    const onChange = vi.fn()
    render(
      <WordTabs
        label="Year"
        value={2026}
        onChange={onChange}
        segments={[
          { value: 2025, label: '2025' },
          { value: 2026, label: '2026' },
        ]}
      />,
    )
    expect(screen.getByRole('tab', { name: '2026' })).toHaveAttribute('aria-selected', 'true')
    await userEvent.click(screen.getByRole('tab', { name: '2025' }))
    expect(onChange).toHaveBeenCalledWith(2025)
  })
})

describe('LoadMore', () => {
  it('asks for the next page', async () => {
    const onClick = vi.fn()
    render(<LoadMore onClick={onClick} />)
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('load-more')).toBeEnabled()
  })

  it('cannot be clicked again while the next page loads', async () => {
    const onClick = vi.fn()
    render(<LoadMore busy onClick={onClick} />)
    await userEvent.click(screen.getByTestId('load-more'))
    expect(onClick).not.toHaveBeenCalled()
    expect(screen.getByTestId('load-more')).toBeDisabled()
  })
})
