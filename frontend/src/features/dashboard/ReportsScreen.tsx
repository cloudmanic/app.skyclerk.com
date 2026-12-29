//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { Download, ReceiptText } from 'lucide-react'
import { useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { useExpensesByContact, useIncomeByContact, usePnlByCategory, usePnlByLabel } from '../../api/reports'
import { Pill } from '../../design/buttons'
import { PickerRow } from '../../design/fields'
import { RowGroup, RuledStack } from '../../design/groups'
import { MoneyText } from '../../design/marks'
import { useOverlay } from '../../design/overlays'
import { NavRow } from '../../design/rows'
import { Screen } from '../../design/screen'
import { EmptyState, ErrorState, LoadingState } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { downloadCsv } from '../../lib/csv'
import { cx } from '../../lib/cx'
import { rangeText, type DayRange } from './ranges'
import { ReportChart } from './ReportChart'
import { FromRow, PresetRow, ToRow, useReportRange } from './ReportDates'
import { buildTable, csvFileName, parseKind, REPORT_KINDS, reportFacts, rowName, tableCsv, type ReportKind, type ReportTable } from './reportTable'

/**
 * Loads the chosen report for the chosen days. Each report keeps its own last answer, so new days show the
 * rows of the days before, and another report starts from nothing instead of showing the wrong rows.
 */
function useReport(kind: ReportKind, range: DayRange) {
  const days = { start: range.start, end: range.end }
  const options = (own: ReportKind) => ({ enabled: own === kind, keepPrevious: true })
  const queries = {
    category: usePnlByCategory(days, options('category')),
    label: usePnlByLabel(days, options('label')),
    income: useIncomeByContact(days, options('income')),
    expense: useExpensesByContact(days, options('expense')),
  }
  return queries[kind]
}

/**
 * Where the money came from and went, by category, label or contact, for any days: a chart, the table under
 * it, and the same rows as a file.
 */
export function ReportsScreen() {
  const overlay = useOverlay()
  const [params, setParams] = useSearchParams()
  const kind = parseKind(params.get('report'))
  const facts = reportFacts(kind)
  const [range, setRange] = useReportRange()
  const query = useReport(kind, range)
  const table = useMemo(() => (query.data ? buildTable(kind, query.data) : null), [kind, query.data])
  // Rows of the days asked before stay in place, dimmed, until the answer for the chosen days arrives.
  const isCurrent = Boolean(table) && !query.isPlaceholderData
  const canExport = isCurrent && table !== null && table.rows.length > 0

  /** Offers the four reports and puts the choice in the address. */
  async function pickKind() {
    const picked = await overlay.pickOne<ReportKind>({ title: 'Report', options: REPORT_KINDS.map((value) => ({ value, label: reportFacts(value).title })), selected: kind })
    if (!picked || picked === kind) return
    setParams(
      (old) => {
        const next = new URLSearchParams(old)
        if (picked === 'category') next.delete('report')
        else next.set('report', picked)
        return next
      },
      { replace: true },
    )
  }

  /** Saves the rows on screen as a file for a spreadsheet. */
  function exportCsv() {
    if (canExport && table) downloadCsv(csvFileName(kind, range), tableCsv(table))
  }

  return (
    <Screen
      title="Reports"
      headline={facts.headline}
      trailing={<span className="hidden md:inline">{rangeText(range)}</span>}
      width="wide"
      placement="side"
      back="/"
      hero={<PresetRow range={range} onChange={setRange} className="mt-3.5" />}
      bottom={
        <Pill variant="main" size="big" icon={<Download size={20} strokeWidth={2.4} />} disabled={!canExport} onClick={exportCsv} data-testid="report-export">
          Export to CSV
        </Pill>
      }
    >
      <RuledStack>
        <PickerRow label="Report" value={facts.title} onClick={() => void pickKind()} />
        <FromRow range={range} onChange={setRange} />
        <ToRow range={range} onChange={setRange} />
      </RuledStack>
      {table ? (
        <div className={cx('flex flex-col gap-[26px] transition-opacity', !isCurrent && 'opacity-50')} aria-busy={!isCurrent}>
          {table.rows.length === 0 ? (
            <div data-testid="report-empty">
              <EmptyState title="Nothing in this range" message="No entries fall between these two days. Try other dates." />
            </div>
          ) : (
            <>
              <ReportChart table={table} />
              <ReportRows table={table} />
            </>
          )}
        </div>
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <LoadingState text="Adding it up…" />
      )}
      <RowGroup>
        <NavRow title="Income Statement" subtitle="Income, expenses and profit on one page" icon={<ReceiptText size={22} strokeWidth={2.2} />} to="/reports/income-statement" />
      </RowGroup>
    </Screen>
  )
}

/**
 * The table: a name and its amount per row, and under a firm rule the sum, where the rows add up to something.
 */
function ReportRows({ table }: { table: ReportTable }) {
  const facts = reportFacts(table.kind)
  return (
    <div data-testid="report-table">
      <RowGroup title={facts.nameTitle} detail={String(table.rows.length)} trailing={<span className="t-label text-ink2">Amount</span>}>
        {table.rows.map((row) => (
          <div key={row.name} className="flex min-h-[46px] items-center gap-3 py-2" data-testid="report-row">
            <span className="t-body-strong line-clamp-2 min-w-0 flex-1 text-ink">{rowName(row.name)}</span>
            <MoneyText amount={row.amount} />
          </div>
        ))}
        {table.total !== null && facts.totalTitle && (
          // The firm rule that closes a column of figures lies over the thin one of the row before.
          <div className="relative flex min-h-[54px] items-center gap-3 before:absolute before:inset-x-0 before:-top-px before:h-[1.5px] before:bg-rule2" data-testid="report-total">
            <span className="t-name min-w-0 flex-1 text-ink">{facts.totalTitle}</span>
            <span className="t-money-big">
              <MoneyText amount={table.total} sign="negative" className="![font:inherit]" />
            </span>
          </div>
        )}
      </RowGroup>
    </div>
  )
}
