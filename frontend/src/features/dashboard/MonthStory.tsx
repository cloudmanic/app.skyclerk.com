//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState } from 'react'
import { TextLink } from '../../design/buttons'
import { MonthBars, TrendLine } from '../../design/charts'
import { SectionLabel } from '../../design/groups'
import { TotalsStrip } from '../../design/rows'
import { useMoney } from '../../lib/money'
import { bestMonth, CHART_LENGTH, monthAndYear, monthLetter, monthName, type MonthTotals } from './periods'

interface MonthStoryProps {
  /** The months of the trend, oldest first, ending with the current one. */
  months: MonthTotals[]
}

/**
 * The last twelve months as bars, with one month circled in pen and read out below: what came in, what went
 * out and what was left. Choosing a bar circles that month. Under it, the profit of all the months as one line.
 */
export function MonthStory({ months }: MonthStoryProps) {
  const money = useMoney()
  // The month the reader chose, by name. Nothing chosen keeps the pen on the best month.
  const [selection, setSelection] = useState<string | null>(null)

  const shown = months.slice(-CHART_LENGTH)
  const best = bestMonth(shown)
  const chosen = shown.findIndex((month) => month.key === selection)
  const circled = chosen >= 0 ? chosen : (best ?? Math.max(0, shown.length - 1))
  const month = shown[circled]
  const first = months[0]
  const last = months[months.length - 1]

  return (
    <section className="flex flex-col gap-3.5" data-testid="month-story">
      <SectionLabel
        trailing={
          <TextLink to="/reports" arrow className="-mb-2.5" data-testid="open-reports">
            Reports
          </TextLink>
        }
      >
        Month by month
      </SectionLabel>
      <MonthBars
        months={shown.map((item) => ({ label: monthLetter(item), value: item.profit, title: `${monthAndYear(item)}: ${money(item.profit)}` }))}
        note={circled === best ? 'best month' : undefined}
        selected={circled}
        onSelect={(index) => setSelection(shown[index].key)}
      />
      {month && (
        <div className="flex flex-col gap-2.5 pt-0.5" data-testid="month-readout" aria-live="polite">
          <h3 className="t-name text-ink" data-testid="month-name">
            {monthAndYear(month)}
          </h3>
          <TotalsStrip
            className="!gap-x-[18px]"
            items={[
              { label: 'came in', amount: month.income, flow: 'in' },
              { label: 'went out', amount: month.expense, flow: 'out' },
              { label: month.profit < 0 ? 'lost' : 'made', amount: month.profit, bySign: true },
            ]}
          />
        </div>
      )}
      {months.length > 1 && first && last && (
        <figure className="flex flex-col gap-1.5 pt-1" data-testid="profit-trend">
          <figcaption className="t-label text-ink2">{`Profit, ${monthName(first).slice(0, 3)} ${first.year} to ${monthName(last).slice(0, 3)} ${last.year}`}</figcaption>
          <TrendLine values={months.map((item) => item.profit)} label={`Profit by month over ${months.length} months`} height={56} />
        </figure>
      )}
    </section>
  )
}
