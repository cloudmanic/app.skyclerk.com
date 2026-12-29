//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { ListFilter } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Pill } from '../../design/buttons'
import { SearchField } from '../../design/fields'
import { TotalsStrip, type TotalItem } from '../../design/rows'
import type { Totals } from './totals'

/** How long the search waits after the last key before it asks the server, in milliseconds. */
export const SEARCH_DELAY = 400

interface SearchBoxProps {
  /** The search the list is showing now. */
  value: string
  onSearch: (text: string) => void
}

/**
 * The search box of the ledger. It waits for a pause in the typing before it searches, so the server is
 * not asked once for every letter. Only contact names are searched, which the prompt says.
 */
export function SearchBox({ value, onSearch }: SearchBoxProps) {
  const [text, setText] = useState(value)
  const [sent, setSent] = useState(value)
  const [shown, setShown] = useState(value)
  // The search can change from outside, by a cleared filter or a step back. The box then follows it, but
  // not when the change is only its own last search arriving, which would wipe letters typed since.
  if (value !== shown) {
    setShown(value)
    if (value !== sent) {
      setSent(value)
      setText(value)
    }
  }

  const search = useRef(onSearch)
  useEffect(() => {
    search.current = onSearch
  })

  const wanted = text.trim()
  useEffect(() => {
    if (wanted === sent) return
    const timer = window.setTimeout(() => {
      setSent(wanted)
      search.current(wanted)
    }, SEARCH_DELAY)
    return () => window.clearTimeout(timer)
  }, [wanted, sent])

  return <SearchField value={text} onChange={setText} placeholder="Search by name" className="min-w-0 flex-1" />
}

/**
 * Turns the totals into the three figures of the strip. Money that went out is written without a minus,
 * because the words under it already say which way it went.
 */
function totalItems(totals: Totals | undefined): TotalItem[] {
  if (!totals) return ['came in', 'went out', 'profit'].map((label) => ({ label, text: '…' }))
  return [
    { label: 'came in', amount: totals.income, flow: 'in' },
    { label: 'went out', amount: Math.abs(totals.expense), flow: 'out' },
    { label: 'profit', amount: totals.profit, bySign: true },
  ]
}

interface LedgerHeroProps {
  /** What the entries on screen come to, or nothing while that is not known. */
  totals: Totals | undefined
  search: string
  onSearch: (text: string) => void
  /** How many choices of the filter sheet are in use. */
  choices: number
  onOpenFilters: () => void
}

/**
 * What stands in the ledger's hero under the headline: what came in, went out and was left over for the
 * entries on screen, the search, and the key to the filters.
 */
export function LedgerHero({ totals, search, onSearch, choices, onOpenFilters }: LedgerHeroProps) {
  return (
    <div className="mt-4 flex flex-col gap-4">
      <div data-testid="ledger-totals" aria-busy={!totals}>
        <TotalsStrip items={totalItems(totals)} />
      </div>
      <div className="flex items-center gap-2.5">
        <SearchBox value={search} onSearch={onSearch} />
        <Pill variant={choices > 0 ? 'main' : 'plain'} size="regular" icon={<ListFilter size={17} strokeWidth={2.6} aria-hidden="true" />} onClick={onOpenFilters} data-testid="open-filters">
          {choices > 0 ? `Filter · ${choices}` : 'Filter'}
        </Pill>
      </div>
    </div>
  )
}
