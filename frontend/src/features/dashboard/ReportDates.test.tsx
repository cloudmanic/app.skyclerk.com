//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RuledStack } from '../../design/groups'
import { renderScreen } from '../../test/render'
import { FromRow, PresetRow, ToRow, useReportRange } from './ReportDates'

/** A page with every date control wired to the address, the way the report screens wire them. */
function Dates() {
  const [range, setRange] = useReportRange()
  return (
    <>
      <PresetRow range={range} onChange={setRange} />
      <RuledStack>
        <FromRow range={range} onChange={setRange} />
        <ToRow range={range} onChange={setRange} />
      </RuledStack>
      <p data-testid="range">{`${range.start} ${range.end}`}</p>
    </>
  )
}

/** Returns the quick range that is circled, or nothing. */
function chosenPreset(): string | undefined {
  return screen.getAllByRole('tab').find((tab) => tab.getAttribute('aria-selected') === 'true')?.textContent ?? undefined
}

describe('report dates', () => {
  beforeEach(() => {
    // Only the clock is held still, so "this year" is the same year on every run.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 29, 15) })
  })

  it('starts on this year so far', () => {
    renderScreen(<Dates />, { route: '/reports' })
    expect(screen.getByTestId('range')).toHaveTextContent('2026-01-01 2026-12-29')
    expect(screen.getByLabelText('From')).toHaveValue('2026-01-01')
    expect(screen.getByLabelText('To')).toHaveValue('2026-12-29')
  })

  it('names the quick ranges after the months and years they cover', () => {
    renderScreen(<Dates />, { route: '/reports' })
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Dec', 'Nov', '2026', '2025'])
    expect(screen.getByRole('tablist')).toHaveAccessibleName('Quick ranges')
  })

  it('reads the days from the address', () => {
    renderScreen(<Dates />, { route: '/reports?start=2026-02-01&end=2026-02-28' })
    expect(screen.getByTestId('range')).toHaveTextContent('2026-02-01 2026-02-28')
    expect(chosenPreset()).toBeUndefined()
  })

  it('falls back to this year so far for days it cannot read', () => {
    renderScreen(<Dates />, { route: '/reports?start=nonsense&end=2026-02-31' })
    expect(screen.getByTestId('range')).toHaveTextContent('2026-01-01 2026-12-29')
  })

  it('puts a quick range in the address and circles it', async () => {
    const { user, location } = renderScreen(<Dates />, { route: '/reports' })
    await user.click(screen.getByRole('tab', { name: 'Nov' }))
    expect(location()).toBe('/reports?start=2026-11-01&end=2026-11-30')
    expect(chosenPreset()).toBe('Nov')
    await user.click(screen.getByRole('tab', { name: '2025' }))
    expect(location()).toBe('/reports?start=2025-01-01&end=2025-12-31')
    expect(chosenPreset()).toBe('2025')
  })

  it('circles the quick range the address already holds', () => {
    const month = renderScreen(<Dates />, { route: '/reports?start=2026-12-01&end=2026-12-29' })
    expect(chosenPreset()).toBe('Dec')
    month.unmount()
    renderScreen(<Dates />, { route: '/reports' })
    expect(chosenPreset()).toBe('2026')
  })

  it('ends a month that is still running today', async () => {
    const { user } = renderScreen(<Dates />, { route: '/reports?start=2026-11-01&end=2026-11-30' })
    await user.click(screen.getByRole('tab', { name: 'Dec' }))
    expect(screen.getByTestId('range')).toHaveTextContent('2026-12-01 2026-12-29')
  })

  it('puts a day that was picked in the address', () => {
    const { location } = renderScreen(<Dates />, { route: '/reports' })
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-03-15' } })
    expect(location()).toBe('/reports?start=2026-03-15')
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-06-30' } })
    expect(location()).toBe('/reports?start=2026-03-15&end=2026-06-30')
    expect(screen.getByTestId('range')).toHaveTextContent('2026-03-15 2026-06-30')
  })

  it('leaves the days out of the address when they are the ones a report starts on', async () => {
    const { user, location } = renderScreen(<Dates />, { route: '/reports?start=2026-11-01&end=2026-11-30' })
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-01-01' } })
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-29' } })
    expect(location()).toBe('/reports')
    await user.click(screen.getByRole('tab', { name: 'Dec' }))
    expect(location()).toBe('/reports?start=2026-12-01')
  })

  it('never lets the range run backwards', () => {
    renderScreen(<Dates />, { route: '/reports?start=2026-03-01&end=2026-03-31' })
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-05-10' } })
    expect(screen.getByTestId('range')).toHaveTextContent('2026-05-10 2026-05-10')
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-02-01' } })
    expect(screen.getByTestId('range')).toHaveTextContent('2026-02-01 2026-02-01')
  })

  it('keeps what else the address holds', async () => {
    const { user, location } = renderScreen(<Dates />, { route: '/reports?report=label' })
    await user.click(screen.getByRole('tab', { name: 'Nov' }))
    expect(location()).toBe('/reports?report=label&start=2026-11-01&end=2026-11-30')
  })

  it('does not add a step to the browser’s history for each change', async () => {
    const { user, router } = renderScreen(<Dates />, { route: '/reports' })
    await user.click(screen.getByRole('tab', { name: 'Nov' }))
    await user.click(screen.getByRole('tab', { name: 'Dec' }))
    expect(router.state.historyAction).toBe('REPLACE')
  })
})
