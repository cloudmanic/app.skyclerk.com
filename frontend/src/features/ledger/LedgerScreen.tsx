//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Outlet, useMatch, useSearchParams } from 'react-router'
import { useShell } from '../../app/shell-context'
import { cx } from '../../lib/cx'
import { readFilter, writeFilter, type FilterEdit } from './filters'
import { LedgerList } from './LedgerList'

// The list and the open entry side by side. Until the window is wide, each half is no wider than a phone,
// so both keep a phone's side margins.
const SPLIT = "lg:grid lg:grid-cols-2 lg:max-xl:[&_[class*='lg:px-10']]:px-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,min(480px,42%))]"

/**
 * The ledger: every entry, newest first, and the entry the address names. On a phone an open entry takes
 * the place of the list; on a wide window it stands beside it. The filter lives in the address, so a
 * filtered ledger can be bookmarked, reloaded and gone back to.
 */
export function LedgerScreen() {
  const shell = useShell()
  const [params, setParams] = useSearchParams()
  const match = useMatch('/ledger/:id/*')
  const isOpen = match !== null
  const openId = match ? Number(match.params.id) : null
  const filter = useMemo(() => readFilter(params), [params])
  const listBox = useRef<HTMLDivElement>(null)
  const pane = useRef<HTMLElement>(null)
  const listScroll = useRef<number | null>(null)
  const clickScroll = useRef<number | null>(null)

  const editFilter = useCallback((edit: FilterEdit) => setParams((current) => writeFilter(edit(readFilter(current)), current), { replace: true }), [setParams])

  // A link such as /ledger?add=income opens the editor. The word is then taken out of the address, so a
  // reload or a step back does not open it a second time.
  const add = params.get('add')
  const addHandled = useRef(false)
  useEffect(() => {
    if (add === null) {
      addHandled.current = false
      return
    }
    if (addHandled.current) return
    addHandled.current = true
    if (add === 'income' || add === 'expense') shell.addEntry(add)
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete('add')
        return next
      },
      { replace: true },
    )
  }, [add, shell, setParams])

  // The list's own screen names the tab only once, so the name is put back when an entry closes.
  useEffect(() => {
    if (!isOpen) document.title = 'Skyclerk | Ledger'
  }, [isOpen])

  // Where the entry takes the place of the list, it starts at its top, and the list comes back where it was.
  // The list's place is noted at the click, because the page is already shorter by the time the entry is drawn.
  useLayoutEffect(() => {
    if (openId === null) {
      if (listScroll.current !== null) window.scrollTo(0, listScroll.current)
      listScroll.current = null
      return
    }
    pane.current?.scrollTo?.(0, 0)
    const replacesList = listBox.current !== null && listBox.current.offsetParent === null
    if (replacesList && listScroll.current === null) {
      listScroll.current = clickScroll.current ?? 0
      window.scrollTo(0, 0)
    }
    clickScroll.current = null
  }, [openId])

  return (
    <div className={cx(isOpen && SPLIT)}>
      <div ref={listBox} className={cx('min-w-0', isOpen && 'hidden lg:block')} data-testid="ledger-list">
        <LedgerList filter={filter} onFilter={editFilter} openId={openId} onOpen={() => (clickScroll.current = window.scrollY)} />
      </div>
      {isOpen && (
        <aside ref={pane} aria-label="Entry" className="pane min-w-0 lg:sticky lg:top-0 lg:h-dvh lg:overflow-y-auto lg:border-l-[1.5px] lg:border-rule2" data-testid="ledger-pane">
          <Outlet />
        </aside>
      )}
    </div>
  )
}
