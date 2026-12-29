//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { Download, FileText } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useCategories } from '../../api/categories'
import { useAccount } from '../../api/core'
import { getIncomeStatementPdf, usePnlByCategory } from '../../api/reports'
import { Pill, TextButton } from '../../design/buttons'
import { RuledStack } from '../../design/groups'
import { Figure } from '../../design/marks'
import { useOverlay } from '../../design/overlays'
import { TotalsStrip } from '../../design/rows'
import { Screen } from '../../design/screen'
import { EmptyState, ErrorState, LoadingState } from '../../design/states'
import { errorMessage, saveBlob } from '../../lib/api'
import { downloadCsv } from '../../lib/csv'
import { cx } from '../../lib/cx'
import { useMoney } from '../../lib/money'
import { figureSize } from './figureSize'
import { FromRow, PresetRow, ToRow, useReportRange } from './ReportDates'
import { buildStatement, csvName, kindsByName, statementCsv } from './statement'
import { PrintedStatement, StatementPaper } from './StatementPaper'

/** What to say when the PDF fails without a reason from the server. */
const PDF_FALLBACK = 'We could not create your PDF. Please try again.'

/**
 * The income statement: what came in and what went out by category for any days, and what was left. It can be
 * printed, saved as a PDF and saved as a file for a spreadsheet.
 */
export function IncomeStatementScreen() {
  const overlay = useOverlay()
  const money = useMoney()
  const { account } = useAccount()
  const [range, setRange] = useReportRange()
  const [isFetchingPdf, setFetchingPdf] = useState(false)

  const report = usePnlByCategory({ start: range.start, end: range.end }, { keepPrevious: true })
  // A category's kind files a refund under its own half, as the PDF does. Without the list the sign decides.
  const categories = useCategories()
  const statement = useMemo(
    () => (report.data && !categories.isPending ? buildStatement(report.data, kindsByName(categories.data ?? [])) : null),
    [report.data, categories.isPending, categories.data],
  )
  // The statement of the days asked before stays in place, dimmed, until the one for the chosen days arrives.
  const isCurrent = statement !== null && !report.isPlaceholderData
  const canShare = isCurrent && statement !== null && !statement.isEmpty

  /** Fetches the PDF for the days on screen and saves it. A second press while it is on its way does nothing. */
  async function downloadPdf() {
    if (!canShare || isFetchingPdf) return
    setFetchingPdf(true)
    try {
      const { blob, filename } = await getIncomeStatementPdf(range)
      saveBlob(blob, filename)
    } catch (error) {
      await overlay.message({ title: 'The PDF was not created', message: errorMessage(error, PDF_FALLBACK) })
    } finally {
      setFetchingPdf(false)
    }
  }

  /** Saves the lines on screen as a file for a spreadsheet. */
  function exportCsv() {
    if (canShare && statement) downloadCsv(csvName(range), statementCsv(statement))
  }

  return (
    <Screen
      title="Income Statement"
      width="wide"
      placement="side"
      back="/reports"
      backLabel="Reports"
      hero={
        <div>
          <PresetRow range={range} onChange={setRange} className="mt-3.5" />
          {statement && !statement.isEmpty && (
            <div className={cx('@container mt-3.5 flex flex-col gap-2 transition-opacity', !isCurrent && 'opacity-50')} data-testid="statement-summary">
              <span>
                <Figure text={money(statement.profit, { sign: 'negative' })} size={figureSize(money(statement.profit, { sign: 'negative' }), 60)} flow={statement.profit < 0 ? 'out' : 'in'} />
              </span>
              <span className="t-verb text-ink">{statement.profit < 0 ? 'loss' : 'profit'}</span>
              <TotalsStrip
                className="mt-3.5 hidden md:flex"
                items={[
                  { label: 'came in', amount: statement.totalIncome, flow: 'in' },
                  { label: 'went out', amount: statement.totalExpenses, flow: 'out' },
                ]}
              />
            </div>
          )}
        </div>
      }
      bottom={
        <>
          <Pill size="big" fills={false} className="min-w-0 flex-1" icon={<FileText size={20} strokeWidth={2.4} />} busy={isFetchingPdf} disabled={!canShare} onClick={() => void downloadPdf()} data-testid="statement-pdf">
            PDF
          </Pill>
          <Pill variant="main" size="big" fills={false} className="min-w-0 flex-1" icon={<Download size={20} strokeWidth={2.4} />} disabled={!canShare || isFetchingPdf} onClick={exportCsv} data-testid="statement-csv">
            CSV
          </Pill>
        </>
      }
    >
      <RuledStack>
        <FromRow range={range} onChange={setRange} />
        <ToRow range={range} onChange={setRange} />
      </RuledStack>
      {statement ? (
        <div className={cx('flex flex-col gap-[26px] transition-opacity', !isCurrent && 'opacity-50')} aria-busy={!isCurrent}>
          {statement.isEmpty ? (
            <div data-testid="statement-empty">
              <EmptyState title="Nothing in this range" message="No entries fall between these two days. Try other dates." />
            </div>
          ) : (
            <StatementPaper statement={statement} range={range} businessName={account?.name ?? ''} />
          )}
        </div>
      ) : report.isError ? (
        <ErrorState message={errorMessage(report.error)} onRetry={() => void report.refetch()} />
      ) : (
        <LoadingState text="Adding it up…" />
      )}
      {canShare && statement && (
        <div className="-mt-3">
          <TextButton onClick={() => window.print()} data-testid="statement-print">
            Print this statement
          </TextButton>
          <PrintedStatement statement={statement} range={range} businessName={account?.name ?? ''} />
        </div>
      )}
    </Screen>
  )
}
