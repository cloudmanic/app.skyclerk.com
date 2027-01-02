//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { EmptyState, ErrorState, FormError, FormNote, LoadingState, SectionState, Spinner } from './states'

describe('Spinner', () => {
  it('tells screen readers that something is loading', () => {
    render(<Spinner />)
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument()
  })

  it('says what it is given to say', () => {
    render(<Spinner label="Working" />)
    expect(screen.getByRole('status', { name: 'Working' })).toBeInTheDocument()
  })

  it('draws three dots of the size asked for', () => {
    render(<Spinner size={8} />)
    const dots = [...screen.getByRole('status').children] as HTMLElement[]
    expect(dots).toHaveLength(3)
    for (const dot of dots) {
      expect(dot.style.width).toBe('8px')
      expect(dot.style.height).toBe('8px')
    }
  })
})

describe('LoadingState', () => {
  it('shows and says "Loading…" unless given other words', () => {
    render(<LoadingState />)
    expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument()
    expect(screen.getByText('Loading…')).toBeVisible()
  })

  it('shows the words it is given, and says them once', () => {
    render(<LoadingState text="Opening your books…" />)
    expect(screen.getByRole('status', { name: 'Opening your books…' })).toBeInTheDocument()
    // The written words are for the eye; the spinner already speaks them.
    expect(screen.getByText('Opening your books…')).toHaveAttribute('aria-hidden', 'true')
  })
})

describe('EmptyState', () => {
  it('shows a heading alone', () => {
    const { container } = render(<EmptyState title="No entries yet" />)
    expect(screen.getByRole('heading', { level: 2, name: 'No entries yet' })).toBeInTheDocument()
    expect(container.querySelector('p')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('shows its icon, its message and the ways to start', () => {
    render(
      <EmptyState icon={<svg data-testid="icon" />} title="No entries yet" message="Add your first income or expense.">
        <button type="button">Add income</button>
        <button type="button">Add expense</button>
      </EmptyState>,
    )
    expect(screen.getByTestId('icon')).toBeInTheDocument()
    expect(screen.getByText('Add your first income or expense.')).toBeInTheDocument()
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Add income', 'Add expense'])
  })
})

describe('ErrorState', () => {
  it('announces what went wrong', () => {
    render(<ErrorState message="We could not reach Skyclerk." />)
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Did not load')
    expect(alert).toHaveTextContent('We could not reach Skyclerk.')
  })

  it('has no way to try again unless given one', () => {
    render(<ErrorState message="Broken." />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('tries again when asked', async () => {
    const onRetry = vi.fn()
    render(<ErrorState message="Broken." onRetry={onRetry} />)
    await userEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})

describe('SectionState', () => {
  it('shows a small spinner while the section loads', () => {
    render(<SectionState />)
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says when the section did not load, and tries again when asked', async () => {
    const onRetry = vi.fn()
    render(<SectionState onRetry={onRetry} />)
    expect(screen.getByRole('alert')).toHaveTextContent('These did not load.')
    expect(screen.queryByRole('status')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})

describe('FormError', () => {
  it('announces what is wrong with the form', () => {
    render(<FormError>Enter your email address and your password.</FormError>)
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your email address and your password.')
    expect(screen.getByTestId('form-error')).toBe(screen.getByRole('alert'))
  })

  it.each([null, undefined, '', false])('draws nothing for %j', (nothing) => {
    const { container } = render(<FormError>{nothing}</FormError>)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('FormNote', () => {
  it('tells the good news', () => {
    render(<FormNote>Your password was changed.</FormNote>)
    expect(screen.getByRole('status')).toHaveTextContent('Your password was changed.')
    expect(screen.getByTestId('form-note')).toBe(screen.getByRole('status'))
  })

  it.each([null, undefined, ''])('draws nothing for %j', (nothing) => {
    const { container } = render(<FormNote>{nothing}</FormNote>)
    expect(container).toBeEmptyDOMElement()
  })
})
