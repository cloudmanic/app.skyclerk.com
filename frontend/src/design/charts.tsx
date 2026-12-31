//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { cx } from '../lib/cx'
import { MoneyText } from './marks'
import { HandNote, PenArrow, PenLoop, Swipe } from './pen'

/** One bar of a month chart. */
export interface MonthBar {
  /** The letter or short name under the bar. */
  label: string
  value: number
  /** What a screen reader and the tooltip say, such as "December 2026: $1,157". */
  title?: string
}

interface MonthBarsProps {
  months: MonthBar[]
  /** The height of the bars' field in pixels. */
  height?: number
  /** A remark in pen beside the circled month, such as "best month". */
  note?: string
  /** The circled month. The best month is circled when this is left out. */
  selected?: number | null
  onSelect?: (index: number) => void
  className?: string
}

/**
 * Returns the index of the highest bar above zero, or nothing when no month made money.
 */
export function bestMonth(months: MonthBar[]): number | null {
  let best: number | null = null
  months.forEach((month, index) => {
    if (month.value > 0 && (best === null || month.value > months[best].value)) best = index
  })
  return best
}

/**
 * Profit by month: gains stand up from the baseline, losses hang down, and one month is circled in pen.
 */
export function MonthBars({ months, height = 110, note, selected, onSelect, className }: MonthBarsProps) {
  const best = bestMonth(months)
  const circled = selected ?? best
  const headroom = circled === null ? 6 : 30
  const up = Math.max(0, ...months.map((month) => month.value))
  const down = Math.max(0, ...months.map((month) => -month.value))
  const total = Math.max(up + down, 1)
  const baseline = headroom + height * (up / total)
  const column = 100 / Math.max(months.length, 1)
  const isLeft = circled !== null && circled > months.length / 2
  return (
    <div className={cx('relative w-full', className)} style={{ height: headroom + height + 30 }}>
      {months.map((month, index) => {
        const length = Math.max(2, height * (Math.abs(month.value) / total))
        const fill = month.value < 0 ? 'var(--bar-down)' : index === best ? 'var(--bar-best)' : 'var(--bar-up)'
        const body = (
          <>
            <span
              aria-hidden="true"
              className="absolute left-1/2 w-[62%] max-w-[18px] -translate-x-1/2 origin-bottom transition-[height,top] duration-500"
              style={{ top: month.value < 0 ? baseline : baseline - length, height: length, backgroundColor: fill, opacity: month.value === 0 ? 0 : 1 }}
            />
            <span
              aria-hidden="true"
              className={cx('t-weekday absolute inset-x-0 text-center tracking-normal', index === circled ? 'font-extrabold text-ink' : 'text-ink2')}
              style={{ top: headroom + height + 10 }}
            >
              {month.label}
            </span>
          </>
        )
        const style = { left: `${index * column}%`, width: `${column}%` }
        return onSelect ? (
          <button
            key={index}
            type="button"
            onClick={() => onSelect(index)}
            aria-label={month.title ?? `${month.label} ${Math.round(month.value)}`}
            aria-pressed={index === circled}
            title={month.title}
            className="absolute inset-y-0 hover:bg-rule/50"
            style={style}
          >
            {body}
          </button>
        ) : (
          <div key={index} className="absolute inset-y-0" style={style} title={month.title}>
            {body}
          </div>
        )
      })}
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 h-[1.5px] bg-ink" style={{ top: baseline - 0.75 }} />
      {circled !== null && (
        <span
          className="pointer-events-none absolute animate-fade"
          style={{ left: `calc(${(circled + 0.5) * column}% - 21px)`, width: 42, top: -4, height: headroom + height + 34 }}
        >
          <PenLoop />
          {note && (
            <span className={cx('absolute top-0 flex w-[170px] items-start gap-0.5', isLeft ? 'right-full mr-1 flex-row justify-end text-right' : 'left-full ml-1 flex-row-reverse justify-end')}>
              <HandNote turn={-4}>{note}</HandNote>
              <PenArrow
                width={30}
                height={20}
                from={[isLeft ? 0.05 : 0.95, 0.3]}
                bend={[0.5, 0.1]}
                to={[isLeft ? 0.92 : 0.08, 0.75]}
                className="mt-1"
              />
            </span>
          )}
        </span>
      )}
    </div>
  )
}

/** One line of a category chart. */
export interface CategoryBar {
  name: string
  amount: number
}

/** The slight turns that keep the swipes from looking ruled. */
const TURNS = [-0.5, 0.4, -0.3, 0.5, -0.4, 0.3]

interface CategoryBarsProps {
  items: CategoryBar[]
  /** The swipe's colour. Red for spending; pass `var(--leaf)` for income. */
  color?: string
  /** Runs when a line is clicked, such as to show the ledger for that category. */
  onSelect?: (item: CategoryBar) => void
  className?: string
}

/**
 * Amounts by name, each name written on a marker swipe as long as its share of the largest.
 */
export function CategoryBars({ items, color = 'var(--blush)', onSelect, className }: CategoryBarsProps) {
  const top = Math.max(0, ...items.map((item) => Math.abs(item.amount)))
  return (
    <ul className={cx('w-full', className)}>
      {items.map((item, index) => {
        const share = top > 0 ? Math.abs(item.amount) / top : 0
        const row = (
          <span className="relative z-0 flex min-h-8 w-full items-center gap-2.5">
            <Swipe
              color={color}
              className="absolute left-0 top-1/2 -z-10 h-[26px] -translate-y-1/2 text-[26px] transition-[width] duration-500"
              style={{ width: `max(40px, ${(share * 60).toFixed(2)}%)`, rotate: `${TURNS[index % TURNS.length]}deg` }}
            />
            <span className="t-body-strong min-w-0 flex-1 truncate pl-[9px] text-left text-ink">{item.name}</span>
            <MoneyText amount={item.amount} sign="none" tone="inherit" className="!text-[15px] !font-semibold text-ink" />
          </span>
        )
        return (
          <li key={`${item.name}-${index}`}>
            {onSelect ? (
              <button type="button" className="block w-full hover:opacity-75" onClick={() => onSelect(item)}>
                {row}
              </button>
            ) : (
              row
            )}
          </li>
        )
      })}
    </ul>
  )
}

/**
 * Returns the points of a trend line in a box, as "x,y" pairs for an SVG polyline.
 */
export function trendPoints(values: number[], width: number, height: number, inset = 7): Array<[number, number]> {
  if (values.length < 2) return []
  const low = Math.min(...values)
  const high = Math.max(...values)
  const range = Math.max(high - low, 1)
  return values.map((value, index) => [
    inset + ((width - inset * 2) * index) / (values.length - 1),
    inset + (height - inset * 2) * (1 - (value - low) / range),
  ])
}

interface TrendLineProps {
  values: number[]
  height?: number
  /** What the line shows, for screen readers. */
  label?: string
  className?: string
}

/**
 * A line through values over time, with a dot on the latest and a dashed line at zero when the values cross it.
 */
export function TrendLine({ values, height = 64, label = 'Trend', className }: TrendLineProps) {
  const width = 300
  const points = trendPoints(values, width, height)
  const low = Math.min(...values)
  const high = Math.max(...values)
  const zero = values.length > 1 && low < 0 && high > 0 ? 7 + (height - 14) * (high / Math.max(high - low, 1)) : null
  const last = points[points.length - 1]
  return (
    <svg
      role="img"
      aria-label={`${label}: ${values.map((value) => Math.round(value)).join(', ')}`}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={cx('w-full overflow-visible', className)}
      style={{ height }}
    >
      {zero !== null && <line x1={0} x2={width} y1={zero} y2={zero} stroke="var(--rule2)" strokeOpacity={0.5} strokeWidth={1.5} strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />}
      <polyline
        points={points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}
        fill="none"
        stroke="var(--pen)"
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      {/* The box is stretched to the width it is given, so the dot is drawn by a stroke that does not stretch. */}
      {last && <circle cx={last[0]} cy={last[1]} r={0.01} fill="none" stroke="var(--pen)" strokeWidth={10} vectorEffect="non-scaling-stroke" />}
    </svg>
  )
}
