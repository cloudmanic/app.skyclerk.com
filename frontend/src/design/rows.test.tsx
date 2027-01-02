//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { toDayString } from '../lib/dates'
import { MINUS, MoneyFormatContext } from '../lib/money'
import { renderScreen } from '../test/render'
import { DayMark, InfoRow, LedgerRow, ListRow, NavRow, ReceiptThumb, ROW_PRESS, TotalsStrip } from './rows'

describe('ListRow', () => {
  it('shows a title alone', () => {
    const { container } = render(<ListRow title="Hilltop Bakery" />)
    expect(screen.getByText('Hilltop Bakery')).toBeInTheDocument()
    expect(container.querySelectorAll('p')).toHaveLength(1)
  })

  it('shows what stands in front, the second line and what stands at the end, in that order', () => {
    const { container } = render(<ListRow title="Hilltop Bakery" subtitle="12 entries" leading={<i data-testid="leading" />} trailing={<i data-testid="trailing" />} />)
    expect(screen.getByText('12 entries')).toBeInTheDocument()
    const row = container.firstElementChild as HTMLElement
    expect(row.firstElementChild).toBe(screen.getByTestId('leading'))
    expect(row.lastElementChild).toBe(screen.getByTestId('trailing'))
  })

  it('can be made to answer the pointer with the shared row classes', () => {
    expect(ROW_PRESS).toContain('text-left')
  })

  it('asks for one width only, so a row that can be pressed reaches both edges of its list', () => {
    expect(ROW_PRESS.split(' ').filter((name) => name.startsWith('w-'))).toEqual(['w-[calc(100%+1rem)]'])
  })
})

describe('NavRow', () => {
  it('is a link when it leads to another screen', async () => {
    const { user, location } = renderScreen(<NavRow title="Contacts" subtitle="People and companies" to="/settings/contacts" />)
    const link = screen.getByRole('link', { name: /Contacts/ })
    expect(link).toHaveAttribute('href', '/settings/contacts')
    expect(link).toHaveTextContent('People and companies')
    await user.click(link)
    expect(location()).toBe('/settings/contacts')
  })

  it('runs its action on the way when it is a link with one', async () => {
    const onClick = vi.fn()
    const { user, location } = renderScreen(<NavRow title="Billing" to="/settings/billing" onClick={onClick} />)
    await user.click(screen.getByRole('link', { name: 'Billing' }))
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(location()).toBe('/settings/billing')
  })

  it('is a button when it only runs an action', async () => {
    const onClick = vi.fn()
    const { user } = renderScreen(<NavRow title="Sign out" onClick={onClick} danger />)
    expect(screen.queryByRole('link')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('shows its icon and the quiet word before the chevron', () => {
    renderScreen(<NavRow title="Plan" value="Yearly" icon={<svg data-testid="icon" />} to="/settings/billing" />)
    const link = screen.getByRole('link', { name: /Plan/ })
    expect(link).toContainElement(screen.getByTestId('icon'))
    expect(link).toHaveTextContent('Yearly')
  })

  it('does nothing and has no chevron when it is switched off', async () => {
    const onClick = vi.fn()
    const { user } = renderScreen(<NavRow title="Add to all projects" subtitle="All your projects have it" onClick={onClick} disabled />)
    const button = screen.getByRole('button', { name: /Add to all projects/ })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button.querySelector('svg')).toBeNull()
    await user.click(button)
    await user.keyboard('{Enter}')
    expect(button).toHaveFocus()
    expect(onClick).not.toHaveBeenCalled()
  })

  it('draws a row that destroys differently from one that does not', () => {
    renderScreen(
      <>
        <NavRow title="Sign out" onClick={() => {}} danger />
        <NavRow title="Support" onClick={() => {}} />
      </>,
    )
    expect(screen.getByText('Sign out').className).not.toBe(screen.getByText('Support').className)
  })
})

describe('InfoRow', () => {
  it('shows a fact with its label', () => {
    render(
      <dl>
        <InfoRow label="Category">Supplies</InfoRow>
      </dl>,
    )
    expect(screen.getByRole('term')).toHaveTextContent('Category')
    expect(screen.getByRole('definition')).toHaveTextContent('Supplies')
  })

  it.each([undefined, null, ''])('says "None" when the value is %j', (value) => {
    render(
      <dl>
        <InfoRow label="Note">{value}</InfoRow>
      </dl>,
    )
    expect(screen.getByRole('definition')).toHaveTextContent('None')
  })

  it('uses the placeholder it is given', () => {
    render(
      <dl>
        <InfoRow label="Labels" placeholder="No labels" />
      </dl>,
    )
    expect(screen.getByRole('definition')).toHaveTextContent('No labels')
  })

  it('shows a zero, which is a value', () => {
    render(
      <dl>
        <InfoRow label="Files">{0}</InfoRow>
      </dl>,
    )
    expect(screen.getByRole('definition')).toHaveTextContent('0')
    expect(screen.getByRole('definition')).not.toHaveTextContent('None')
  })
})

describe('DayMark', () => {
  it('shows the day of the month with the weekday under it', () => {
    const { container } = render(<DayMark date={new Date(2020, 5, 9)} />)
    expect(screen.getByText('9')).toBeInTheDocument()
    expect(screen.getByText('Tue')).toBeInTheDocument()
    expect(screen.queryByText('today')).toBeNull()
    // Only today is circled.
    expect(container.querySelector('svg')).toBeNull()
  })

  it('circles today and writes "today" in place of the weekday', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 29, 9, 30))
    const { container } = render(<DayMark date={new Date(2026, 11, 29)} />)
    expect(screen.getByText('29')).toBeInTheDocument()
    expect(screen.getByText('today')).toBeInTheDocument()
    expect(screen.queryByText('Tue')).toBeNull()
    expect(container.querySelector('svg')).not.toBeNull()
  })

  it('does not circle the same date of another month', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 29, 9, 30))
    render(<DayMark date={new Date(2026, 10, 29)} />)
    expect(screen.queryByText('today')).toBeNull()
    expect(screen.getByText('Sun')).toBeInTheDocument()
  })

  it.each([
    [0, 0],
    [12, 0],
    [23, 59],
  ])('tells machines the same day the user sees, at %d:%d on the user\'s clock', (hour, minute) => {
    // The start and the end of a day fall on another day in UTC for everyone east or west of it.
    const date = new Date(2026, 11, 23, hour, minute)
    const { container } = render(<DayMark date={date} />)
    expect(container.querySelector('time')).toHaveAttribute('datetime', '2026-12-23')
    expect(container.querySelector('time')).toHaveAttribute('datetime', toDayString(date))
  })
})

describe('LedgerRow', () => {
  it('shows who, what for and how much', () => {
    render(<LedgerRow name="City Power" amount={-120.5} meta="Utilities" />)
    expect(screen.getByText('City Power')).toBeInTheDocument()
    expect(screen.getByText('Utilities')).toBeInTheDocument()
    expect(screen.getByText(`${MINUS}$120.50`)).toHaveClass('text-out')
  })

  it('shows income with a plus, in green', () => {
    render(<LedgerRow name="Jane Baker" amount={2400} meta="Sales" />)
    expect(screen.getByText('+$2,400.00')).toHaveClass('text-in')
  })

  it('writes the amount in the currency of the open account', () => {
    const { container } = render(
      <MoneyFormatContext.Provider value={{ currency: 'GBP', locale: 'en-GB' }}>
        <LedgerRow name="City Power" amount={-120.5} meta="Utilities" />
      </MoneyFormatContext.Provider>,
    )
    expect(container).toHaveTextContent(`${MINUS}£120.50`)
  })

  it('shows the day only when it is given one', () => {
    const { container, rerender } = render(<LedgerRow name="City Power" amount={-1} meta="Utilities" />)
    expect(container.querySelector('time')).toBeNull()
    rerender(<LedgerRow name="City Power" amount={-1} meta="Utilities" date={new Date(2020, 5, 9)} />)
    expect(container.querySelector('time')).toHaveTextContent('9')
    expect(container.querySelector('time')).toHaveTextContent('Tue')
  })

  it('shows the labels', () => {
    render(<LedgerRow name="City Power" amount={-1} meta="Utilities" labels={['Workshop', 'Tax 2026']} />)
    expect(screen.getByText('Workshop')).toBeInTheDocument()
    expect(screen.getByText('Tax 2026')).toBeInTheDocument()
  })

  it('says how many files are attached, and nothing when there are none', () => {
    const { rerender } = render(<LedgerRow name="City Power" amount={-1} meta="Utilities" />)
    expect(screen.queryByLabelText(/attached/)).toBeNull()
    rerender(<LedgerRow name="City Power" amount={-1} meta="Utilities" attachments={0} />)
    expect(screen.queryByLabelText(/attached/)).toBeNull()
    rerender(<LedgerRow name="City Power" amount={-1} meta="Utilities" attachments={3} />)
    expect(screen.getByLabelText('3 attached')).toHaveTextContent('3')
  })

  it('shows the initials of the contact, and the picture when there is one', () => {
    const { container, rerender } = render(<LedgerRow name="City Power" amount={-1} meta="Utilities" />)
    expect(container).toHaveTextContent('CP')
    expect(container.querySelector('img')).toBeNull()
    rerender(<LedgerRow name="City Power" amount={-1} meta="Utilities" avatarUrl="https://files.example.test/cp.png" />)
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://files.example.test/cp.png')
  })

  it('marks the name of the row whose entry is open', () => {
    const { rerender } = render(<LedgerRow name="City Power" amount={-1} meta="Utilities" />)
    const name = screen.getByText('City Power')
    expect(name.querySelector('[aria-hidden="true"]')).toBeNull()
    rerender(<LedgerRow name="City Power" amount={-1} meta="Utilities" open />)
    expect(screen.getByText('City Power').querySelector('[aria-hidden="true"]')).not.toBeNull()
  })

  it('puts what it is given in front of the row', () => {
    const { container } = render(<LedgerRow name="City Power" amount={-1} meta="Utilities" date={new Date(2020, 5, 9)} leading={<input type="checkbox" aria-label="Select City Power" />} />)
    expect((container.firstElementChild as HTMLElement).firstElementChild).toBe(screen.getByRole('checkbox', { name: 'Select City Power' }))
  })
})

describe('TotalsStrip', () => {
  /** Returns the figure that stands with a label. */
  function figureFor(label: string): HTMLElement {
    return within(screen.getByText(label).parentElement as HTMLElement).getByRole('definition')
  }

  it('shows each figure with the words that say what it is', () => {
    render(
      <TotalsStrip
        items={[
          { label: 'Income', amount: 5000 },
          { label: 'Expenses', amount: -1200.5 },
          { label: 'Entries', text: '32' },
        ]}
      />,
    )
    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual(['Income', 'Expenses', 'Entries'])
    expect(figureFor('Income')).toHaveTextContent('$5,000.00')
    expect(figureFor('Income')).not.toHaveTextContent('+')
    expect(figureFor('Expenses')).toHaveTextContent(`${MINUS}$1,200.50`)
    expect(figureFor('Entries')).toHaveTextContent('32')
  })

  it('colours a text that is given a way, and no other', () => {
    render(
      <TotalsStrip
        items={[
          { label: 'outstanding', text: '$1,200.00' },
          { label: 'late', text: '$400.00', flow: 'out' },
        ]}
      />,
    )
    expect(figureFor('late')).toHaveClass('text-out')
    expect(figureFor('outstanding')).toHaveClass('text-ink')
  })

  it('writes zero for an item that has neither an amount nor text', () => {
    render(<TotalsStrip items={[{ label: 'Profit' }]} />)
    expect(figureFor('Profit')).toHaveTextContent('$0.00')
  })

  it('shows plain text in place of an amount, also when the text is empty of digits', () => {
    render(<TotalsStrip items={[{ label: 'Best month', text: 'December', amount: 5 }]} />)
    expect(figureFor('Best month')).toHaveTextContent('December')
    expect(figureFor('Best month')).not.toHaveTextContent('$')
  })

  it('takes the colour of the surface unless told to colour an amount', () => {
    render(
      <TotalsStrip
        items={[
          { label: 'Plain', amount: -5 },
          { label: 'Forced in', amount: -5, flow: 'in' },
          { label: 'Forced out', amount: 5, flow: 'out' },
          { label: 'By sign up', amount: 5, bySign: true },
          { label: 'By sign down', amount: -5, bySign: true },
          { label: 'By sign zero', amount: 0, bySign: true },
        ]}
      />,
    )
    /** Returns the colour classes on the amount that stands with a label. */
    const colours = (label: string) => [...(figureFor(label).firstElementChild as HTMLElement).classList].filter((name) => name === 'text-in' || name === 'text-out')
    expect(colours('Plain')).toEqual([])
    expect(colours('Forced in')).toEqual(['text-in'])
    expect(colours('Forced out')).toEqual(['text-out'])
    expect(colours('By sign up')).toEqual(['text-in'])
    expect(colours('By sign down')).toEqual(['text-out'])
    expect(colours('By sign zero')).toEqual([])
  })
})

describe('ReceiptThumb', () => {
  it('shows the server\'s small picture when there is one, whatever the state', () => {
    const { container, rerender } = render(<ReceiptThumb url="https://files.example.test/r.jpg" />)
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://files.example.test/r.jpg')
    expect(container.querySelector('img')).toHaveAttribute('alt', '')
    rerender(<ReceiptThumb url="https://files.example.test/r.jpg" mode="unreadable" />)
    expect(container.querySelector('img')).not.toBeNull()
  })

  it('draws a stand-in for each state when there is no picture', () => {
    const drawn = ([undefined, 'plain', 'reading', 'unreadable'] as const).map((mode) => {
      const { container } = render(<ReceiptThumb mode={mode} url={null} />)
      const thumb = container.firstElementChild as HTMLElement
      expect(container.querySelector('img')).toBeNull()
      expect(thumb).toHaveAttribute('aria-hidden', 'true')
      return thumb.outerHTML
    })
    expect(drawn[0]).toBe(drawn[1])
    expect(new Set(drawn).size).toBe(3)
  })

  it('tells the caller when the picture does not load', () => {
    const onError = vi.fn()
    const { container } = render(<ReceiptThumb url="https://files.example.test/gone.jpg" onError={onError} />)
    fireEvent.error(container.querySelector('img') as HTMLImageElement)
    expect(onError).toHaveBeenCalledOnce()
  })
})
