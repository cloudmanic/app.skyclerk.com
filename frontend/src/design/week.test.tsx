//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../test/render'
import { DayStepper, WeekStrip, type DayStepperProps, type WeekStripProps } from './week'

const TODAY = '2026-12-31'

/** Holds the day of a stepper the way a screen does. */
function Held({ start, onChange, ...props }: { start: string; onChange?: (day: string) => void } & Partial<DayStepperProps>) {
  const [day, setDay] = useState(start)
  return (
    <DayStepper
      today={TODAY}
      {...props}
      day={day}
      onChange={(next) => {
        setDay(next)
        onChange?.(next)
      }}
    />
  )
}

/** Returns the title of the stepper as a screen reader gets it. */
const title = () => screen.getByRole('heading')

describe('DayStepper', () => {
  it('moves a day at a time over the end of a month and a year', async () => {
    const onChange = vi.fn()
    render(<Held start="2026-11-30" onChange={onChange} />)
    expect(title()).toHaveAccessibleName('Monday, Nov 30')
    await userEvent.click(screen.getByRole('button', { name: 'Next day' }))
    expect(onChange).toHaveBeenLastCalledWith('2026-12-01')
    expect(title()).toHaveAccessibleName('Tuesday, Dec 1')
    await userEvent.click(screen.getByRole('button', { name: 'Previous day' }))
    expect(onChange).toHaveBeenLastCalledWith('2026-11-30')
  })

  it('names the year when it is not this year', () => {
    render(<Held start="2027-01-01" />)
    expect(title()).toHaveAccessibleName('Friday, Jan 1, 2027')
  })

  it('moves a week at a time and keeps the weekday', async () => {
    const onChange = vi.fn()
    render(<Held start="2026-12-30" step="week" onChange={onChange} />)
    expect(title()).toHaveAccessibleName('Dec 28 – Jan 3')
    await userEvent.click(screen.getByRole('button', { name: 'Previous week' }))
    expect(onChange).toHaveBeenLastCalledWith('2026-12-23')
    expect(title()).toHaveAccessibleName('Dec 21 – 27')
    await userEvent.click(screen.getByRole('button', { name: 'Next week' }))
    await userEvent.click(screen.getByRole('button', { name: 'Next week' }))
    expect(onChange).toHaveBeenLastCalledWith('2027-01-06')
    expect(title()).toHaveAccessibleName('Jan 4 – 10, 2027')
  })

  it('starts the week on the day of the business', () => {
    render(<Held start="2026-12-30" step="week" weekStart="sunday" />)
    expect(title()).toHaveAccessibleName('Dec 27 – Jan 2')
  })

  it('offers today only when another day is shown', async () => {
    const onChange = vi.fn()
    render(<Held start="2026-12-30" onChange={onChange} />)
    await userEvent.click(screen.getByRole('button', { name: 'Today' }))
    expect(onChange).toHaveBeenLastCalledWith(TODAY)
    expect(title()).toHaveAccessibleName('Thursday, Dec 31')
    expect(screen.queryByRole('button', { name: 'Today' })).toBeNull()
    // The button that had the keyboard is gone, and the keyboard must not get lost with it.
    expect(screen.getByRole('button', { name: 'Previous day' })).toHaveFocus()
  })

  it('offers today only when another week is shown', async () => {
    render(<Held start="2026-12-28" step="week" />)
    expect(screen.queryByRole('button', { name: 'Today' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Next week' }))
    await userEvent.click(screen.getByRole('button', { name: 'Today' }))
    expect(title()).toHaveAccessibleName('Dec 28 – Jan 3')
  })

  it('has a title that a screen reader speaks when it changes', () => {
    render(<Held start={TODAY} />)
    expect(title()).toHaveAttribute('aria-live', 'polite')
  })
})

const SECONDS = [23400, 26100, 20700, 26100, 0, 0, 0]
const DAYS = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'].map((day, index) => ({ day, seconds: SECONDS[index] }))

/** Draws a strip with the props a test adds. */
function strip(props: Partial<WeekStripProps> = {}) {
  return renderScreen(<WeekStrip days={DAYS} selected="2026-12-30" today={TODAY} format="hhmm" {...props} />, { signedIn: false })
}

describe('WeekStrip', () => {
  it('names each day with its time, and says which one is open and which is today', () => {
    strip({ onSelect: () => {} })
    const names = screen.getAllByRole('button').map((day) => day.querySelector('.sr-only')?.textContent)
    expect(names).toEqual([
      'Monday, December 28, 6:30',
      'Tuesday, December 29, 7:15',
      'Wednesday, December 30, 5:45, selected',
      'Thursday, December 31, 7:15, today',
      'Friday, January 1, 0:00',
      'Saturday, January 2, 0:00',
      'Sunday, January 3, 0:00',
    ])
    expect(screen.getByRole('button', { name: 'Wednesday, December 30, 5:45, selected' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('button', { name: 'Thursday, December 31, 7:15, today' })).toHaveAttribute('aria-current', 'date')
  })

  it('can mark and circle the same day', () => {
    strip({ onSelect: () => {}, selected: TODAY })
    const day = screen.getByRole('button', { name: 'Thursday, December 31, 7:15, selected, today' })
    expect(day.querySelector('svg')).toBeInTheDocument()
    expect(within(day).getByText('7:15').querySelector('[aria-hidden]')).toBeInTheDocument()
    for (const other of screen.getAllByRole('button').filter((button) => button !== day)) expect(other.querySelector('svg')).toBeNull()
  })

  it('has names of one letter for a phone and short ones for more room', () => {
    strip()
    expect(screen.getByText('W')).toHaveClass('md:hidden')
    expect(screen.getByText('Wed')).toHaveClass('max-md:hidden')
  })

  it('adds up the week from its seconds', () => {
    strip()
    expect(screen.getByText('Week').parentElement).toHaveTextContent('Week 26:45')
  })

  it('does not add up what is shown', () => {
    strip({ days: DAYS.map(({ day }, index) => ({ day, seconds: index < 3 ? 1200 : 0 })), format: 'decimal' })
    expect(screen.getAllByText('0.33')).toHaveLength(3)
    expect(screen.getByText('Week').parentElement).toHaveTextContent('Week 1.00')
  })

  it('makes a day without time quiet', () => {
    strip({ selected: undefined })
    expect(screen.getByText('6:30').parentElement).toHaveClass('text-ink')
    expect(screen.getAllByText('0:00')[0].parentElement).toHaveClass('text-ink2')
  })

  it('opens a day by a press or by Enter', async () => {
    const onSelect = vi.fn()
    const { user } = strip({ onSelect })
    await user.click(screen.getByRole('button', { name: /December 29/ }))
    expect(onSelect).toHaveBeenLastCalledWith('2026-12-29')
    await user.keyboard('{ArrowLeft}{Enter}')
    expect(onSelect).toHaveBeenLastCalledWith('2026-12-28')
  })

  it('moves between the days with Left and Right, and stops at both ends', async () => {
    const { user } = strip({ onSelect: () => {} })
    const days = screen.getAllByRole('button')
    await user.tab()
    expect(days[0]).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(days[0]).toHaveFocus()
    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(days[2]).toHaveFocus()
    await user.keyboard('{ArrowRight>9/}')
    expect(days[6]).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(days[5]).toHaveFocus()
  })

  it('leaves the browser its own shortcuts on the arrow keys', async () => {
    const { user } = strip({ onSelect: () => {} })
    await user.tab()
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}')
    expect(screen.getAllByRole('button')[0]).toHaveFocus()
  })

  it('can make each day a link', async () => {
    const { user, location } = strip({ hrefFor: (day) => `/time?date=${day}` })
    const links = screen.getAllByRole('link')
    expect(links).toHaveLength(7)
    expect(links[3]).toHaveAttribute('aria-current', 'date')
    await user.click(screen.getByRole('link', { name: /January 1/ }))
    expect(location()).toBe('/time?date=2027-01-01')
  })

  it('has nothing to press when no day can be opened', () => {
    strip()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('Wednesday, December 30, 5:45, selected')).toBeInTheDocument()
  })
})
