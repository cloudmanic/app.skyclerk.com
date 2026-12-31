//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState } from 'react'
import { MoneyText } from '../../design/marks'
import { Looped, Marked, Swipe } from '../../design/pen'
import { useMoney } from '../../lib/money'
import { buildBars, chartFoot, reportFacts, rowName, type ReportBar, type ReportTable } from './reportTable'

/** How far each swipe is turned, so no two neighbours lie alike. */
const TURNS = [-0.4, 0.3, -0.25, 0.4, -0.3, 0.25]

interface ReportChartProps {
  table: ReportTable
}

/**
 * A report as swipes of marker: one per row, as long as its share, with the name written on it. Green is
 * money in and red is money out. The heading reads out the total, or the swipe that was chosen; choosing it
 * again returns to the total.
 */
export function ReportChart({ table }: ReportChartProps) {
  const [selection, setSelection] = useState<string | null>(null)
  const bars = buildBars(table)
  const totalTitle = reportFacts(table.kind).totalTitle
  // A report without a total reads its largest row out until a bar is chosen.
  const chosen = bars.find((bar) => bar.name === selection) ?? (table.total === null ? bars[0] : undefined)
  const gains = bars.filter((bar) => bar.amount >= 0)
  const losses = bars.filter((bar) => bar.amount < 0)

  /** Chooses a bar, or lets go of it when it is chosen already. */
  function choose(name: string) {
    setSelection((now) => (now === name ? null : name))
  }

  return (
    <section className="flex w-full flex-col gap-3" data-testid="report-chart">
      <div className="flex min-h-10 items-end justify-between gap-5" aria-live="polite">
        <h2 className="t-card-title line-clamp-2 min-w-0 text-ink" data-testid="report-chart-name">
          {chosen ? rowName(chosen.name) : totalTitle}
        </h2>
        {/* The amount stands on the highlighter, so it takes the highlighter's own greens and reds. */}
        <Marked className="surface-sun mr-2 shrink-0 !bg-transparent t-money-big">
          <MoneyText amount={chosen?.amount ?? table.total ?? 0} sign="negative" className="![font:inherit]" />
        </Marked>
      </div>
      {/* The words only help where both colours appear; a report by contact has one kind of money. */}
      <Swipes bars={gains} title={losses.length > 0 ? 'came in' : undefined} chosen={chosen?.name} onChoose={choose} />
      <Swipes bars={losses} title={gains.length > 0 ? 'went out' : undefined} chosen={chosen?.name} onChoose={choose} />
      <p className="t-meta text-ink2">{chartFoot(bars.length, table.rows.length)}</p>
    </section>
  )
}

interface SwipesProps {
  bars: ReportBar[]
  title?: string
  chosen?: string
  onChoose: (name: string) => void
}

/**
 * The swipes of one kind of money under a quiet word that names it. The whole line takes the click, since a
 * small share leaves a short swipe.
 */
function Swipes({ bars, title, chosen, onChoose }: SwipesProps) {
  const money = useMoney()
  if (bars.length === 0) return null
  return (
    <div className="flex flex-col gap-0.5">
      {title && <p className="t-label text-ink2">{title}</p>}
      <ul>
        {bars.map((bar, index) => {
          const isChosen = chosen === bar.name
          return (
            <li key={bar.name}>
              <button
                type="button"
                aria-pressed={isChosen}
                aria-label={`${rowName(bar.name)}: ${money(bar.amount)}`}
                onClick={() => onChoose(bar.name)}
                className="relative z-0 flex min-h-9 w-full items-center text-left hover:opacity-80 active:opacity-55"
                data-testid="report-bar"
              >
                <Swipe
                  color={bar.amount < 0 ? 'var(--blush)' : 'var(--leaf)'}
                  className="absolute left-0 top-1/2 -z-10 h-[27px] -translate-y-1/2 text-[27px] transition-[width] duration-500"
                  style={{ width: `max(26px, ${(bar.share * 100).toFixed(2)}%)`, rotate: `${TURNS[index % TURNS.length]}deg` }}
                />
                <Looped on={isChosen} className="t-body-strong h-[30px] max-w-full px-2.5 text-ink">
                  <span className="truncate">{rowName(bar.name)}</span>
                </Looped>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
