//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { ChartColumn, ReceiptText } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useActivities } from '../../api/activities'
import { useAccount } from '../../api/core'
import { useLedgerSummary } from '../../api/ledger'
import { usePnl, usePnlByCategory } from '../../api/reports'
import type { Activity } from '../../api/types'
import { TextLink, WordTabs } from '../../design/buttons'
import { CategoryBars } from '../../design/charts'
import { RowGroup, SectionLabel } from '../../design/groups'
import { Figure } from '../../design/marks'
import { HandNote } from '../../design/pen'
import { ListRow, NavRow, TotalsStrip } from '../../design/rows'
import { Screen } from '../../design/screen'
import { ErrorState, LoadingState } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { formatDayShort, greeting } from '../../lib/dates'
import { useMoney } from '../../lib/money'
import { ActivityRow } from './ActivityRow'
import { figureSize } from './figureSize'
import { MonthStory } from './MonthStory'
import { buildBooks, dashboardRange, headline, insight, lead, parseSpan, SPANS, spanTotals, spanWords, yearRange, type Books, type Span } from './periods'
import { FirstSteps, WelcomeHero } from './Welcome'

/** How many lines of the log the Dashboard shows. */
export const RECENT_ACTIVITY = 10

/** The words on the tabs that choose what the headline adds up. */
const SPAN_TITLES: Record<Span, string> = { month: 'Month', quarter: 'Quarter', year: 'Year' }

/**
 * The first screen: how the business is doing in one sentence, the months as bars, where the money went, what
 * happened lately, and the way to the reports. A business with nothing in its books is shown how to start.
 */
export function DashboardScreen() {
  const { me } = useAccount()
  const [params, setParams] = useSearchParams()
  const span = parseSpan(params.get('span'))

  // One "today" for the whole screen, so the months asked for and the months drawn are the same ones.
  const [today] = useState(() => new Date())

  const months = usePnl({ ...dashboardRange(today), group: 'month' })
  const categories = usePnlByCategory(yearRange(today))
  const log = useActivities({ limit: RECENT_ACTIVITY })
  // The months cover two years at most, so whether the books are empty is asked of the whole ledger.
  const summary = useLedgerSummary()

  const books = useMemo(() => (months.data && categories.data ? buildBooks(months.data, categories.data, today) : null), [months.data, categories.data, today])
  const queries = [months, categories, log, summary]
  const failed = queries.find((query) => query.isError && query.data === undefined)
  const isReady = books !== null && log.data !== undefined && summary.data !== undefined
  const isFirstRun = isReady && summary.data.years.length === 0
  const firstName = (me?.first_name ?? '').trim()

  /** Puts the chosen stretch in the address, so the same view comes back on reload. */
  function chooseSpan(next: Span) {
    setParams(
      (old) => {
        const changed = new URLSearchParams(old)
        if (next === 'year') changed.delete('span')
        else changed.set('span', next)
        return changed
      },
      { replace: true },
    )
  }

  /** Asks again for everything that did not arrive. */
  function retry() {
    for (const query of queries) if (query.isError) void query.refetch()
  }

  return (
    <Screen
      title="Dashboard"
      trailing={formatDayShort(today)}
      width="wide"
      placement="side"
      hidesHeadline
      hero={
        !isReady ? (
          <p className="t-display mt-2 text-ink" data-testid="dashboard-greeting">{`${greeting()}${firstName ? `, ${firstName}` : ''}.`}</p>
        ) : isFirstRun ? (
          <WelcomeHero />
        ) : (
          <Story books={books} span={span} onSpan={chooseSpan} />
        )
      }
    >
      {isReady ? (
        <div className="@container">
          <div className="grid grid-cols-1 gap-x-12 gap-y-[26px] @[820px]:grid-cols-2">
            {isFirstRun ? (
              <FirstSteps />
            ) : (
              <div className="flex min-w-0 flex-col gap-[26px]">
                <MonthStory months={books.trend} />
                <Spending books={books} />
              </div>
            )}
            <div className="flex min-w-0 flex-col gap-[26px]">
              {(!isFirstRun || log.data.items.length > 0) && <Recent activities={log.data.items} />}
              <RowGroup title="Reports">
                <NavRow title="Reports" subtitle="By category, label and contact" icon={<ChartColumn size={22} strokeWidth={2.2} />} to="/reports" />
                <NavRow title="Income Statement" subtitle="Income, expenses and profit" icon={<ReceiptText size={22} strokeWidth={2.2} />} to="/reports/income-statement" />
              </RowGroup>
            </div>
          </div>
        </div>
      ) : failed ? (
        <ErrorState message={errorMessage(failed.error)} onRetry={retry} />
      ) : (
        <LoadingState text="Adding up your year…" />
      )}
    </Screen>
  )
}

interface StoryProps {
  books: Books
  span: Span
  onSpan: (span: Span) => void
}

/**
 * The hero of a business with entries: one sentence with the profit on the highlighter, the tabs that choose
 * the stretch it covers, what came in and went out, and a remark in pen about this month.
 */
function Story({ books, span, onSpan }: StoryProps) {
  const money = useMoney()
  const totals = spanTotals(books, span)
  const figure = money(Math.abs(totals.profit), { sign: 'none' })
  return (
    <div className="mt-2 flex flex-col items-start" data-testid="dashboard-story">
      {/* The sentence is one heading for a screen reader; for the eye it is three lines around the figure. */}
      <h2 className="sr-only" data-testid="dashboard-headline">
        {headline(totals.profit, span, (amount) => money(amount, { sign: 'none' }))}
      </h2>
      <div aria-hidden="true" className="@container flex w-full flex-col items-start gap-0.5">
        {/* In a narrow column the words give way before they would break a short line in two. */}
        <span className="t-display text-ink">
          <span className="[font-size:min(1em,15.5cqw)]">{lead(totals.profit)}</span>
        </span>
        {totals.profit !== 0 && <Figure text={figure} size={figureSize(figure, 82)} flow={totals.profit < 0 ? 'out' : 'in'} className="my-0.5" />}
        <span className="t-display text-ink">
          <span className="[font-size:min(1em,15.5cqw)]">{spanWords(span)}</span>
        </span>
      </div>
      <WordTabs look="loop" label="What the headline adds up" className="mt-4" value={span} onChange={onSpan} segments={SPANS.map((value) => ({ value, label: SPAN_TITLES[value] }))} />
      <TotalsStrip
        className="mt-3.5"
        items={[
          { label: 'came in', amount: totals.income, flow: 'in' },
          { label: 'went out', amount: totals.expense, flow: 'out' },
        ]}
      />
      <p className="mt-4" data-testid="dashboard-insight">
        <HandNote turn={-1.5}>{insight(books.trend, (amount) => money(amount, { sign: 'none', cents: false }))}</HandNote>
      </p>
    </div>
  )
}

/**
 * This year's largest expense categories as swipes of marker.
 */
function Spending({ books }: { books: Books }) {
  return (
    <section className="flex flex-col gap-2.5" data-testid="dashboard-spending">
      <SectionLabel trailing={<span className="t-label text-ink2">{books.year}</span>}>Where it went</SectionLabel>
      {books.topExpenses.length === 0 ? (
        <p className="t-body text-ink2">{`No expenses in ${books.year} yet.`}</p>
      ) : (
        <>
          <CategoryBars items={books.topExpenses} />
          <TextLink to="/reports" arrow className="self-start" data-testid="all-categories">
            All categories
          </TextLink>
        </>
      )}
    </section>
  )
}

/**
 * The latest lines of the log, with the way to all of it.
 */
function Recent({ activities }: { activities: Activity[] }) {
  return (
    <div data-testid="dashboard-activity">
      <RowGroup
        title="Recent activity"
        trailing={
          <TextLink to="/activity" arrow className="-mb-2.5" data-testid="all-activity">
            See all
          </TextLink>
        }
      >
        {activities.length === 0 && <ListRow title="Nothing has happened yet" subtitle="New entries and receipts show up here." />}
        {activities.map((activity) => (
          <ActivityRow key={activity.id} activity={activity} />
        ))}
      </RowGroup>
    </div>
  )
}
