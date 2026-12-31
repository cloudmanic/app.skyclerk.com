//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { WordTabs } from '../../design/buttons'
import { DateField } from '../../design/fields'
import { presetLabel, presetOf, presetRange, PRESETS, readRange, withEnd, withStart, writeRange, type DayRange, type Preset } from './ranges'

/**
 * Keeps the days of a report in the address, so a report can be reloaded, bookmarked and sent to someone.
 */
export function useReportRange(): [DayRange, (range: DayRange) => void] {
  const [params, setParams] = useSearchParams()
  const start = params.get('start')
  const end = params.get('end')
  // The same days must stay the same object, or everything that depends on the range would run on every draw.
  const range = useMemo(() => readRange(new URLSearchParams({ start: start ?? '', end: end ?? '' })), [start, end])
  const setRange = useCallback((next: DayRange) => setParams((old) => writeRange(old, next), { replace: true }), [setParams])
  return [range, setRange]
}

interface RangeProps {
  range: DayRange
  onChange: (range: DayRange) => void
}

/**
 * The quick ranges as a row of words, the one in use circled in pen. No word is circled while the days are of
 * the reader's own choosing. It takes its colours from the surface, so it can stand in a hero.
 */
export function PresetRow({ range, onChange, className }: RangeProps & { className?: string }) {
  return (
    <WordTabs<Preset | 'custom'>
      look="loop"
      label="Quick ranges"
      className={className}
      value={presetOf(range) ?? 'custom'}
      onChange={(preset) => preset !== 'custom' && onChange(presetRange(preset))}
      segments={PRESETS.map((preset) => ({ value: preset, label: presetLabel(preset) }))}
    />
  )
}

/**
 * The first day of a report as a line of a form. A day picked past the last one takes it along, so the range
 * is never backwards.
 */
export function FromRow({ range, onChange }: RangeProps) {
  return <DateField label="From" value={range.start} onChange={(day) => onChange(withStart(range, day))} />
}

/**
 * The last day of a report as a line of a form. A day picked before the first one takes it along.
 */
export function ToRow({ range, onChange }: RangeProps) {
  return <DateField label="To" value={range.end} onChange={(day) => onChange(withEnd(range, day))} />
}
