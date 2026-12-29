//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useEffect, useState } from 'react'
import { getLedger } from '../../api/ledger'
import type { LedgerEntry } from '../../api/types'
import type { EditorMode } from '../../app/shell-context'
import { Screen, Sheet } from '../../design/screen'
import { ErrorState, LoadingState } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { EntryForm } from './EntryForm'

interface EntryEditorSheetProps {
  mode: EditorMode
  onClose: () => void
}

/**
 * The sheet that adds an entry or changes one. An entry to change is read from the server first, and not
 * taken from what a list already holds, because a save replaces its labels and files with what the form has.
 */
export function EntryEditorSheet({ mode, onClose }: EntryEditorSheetProps) {
  const editId = mode.kind === 'edit' ? mode.id : null
  const [entry, setEntry] = useState<LedgerEntry | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (editId === null) return
    let current = true
    getLedger(editId).then(
      (loaded) => current && setEntry(loaded),
      (failure: unknown) => current && setError(failure),
    )
    return () => {
      current = false
    }
  }, [editId, attempt])

  if (mode.kind === 'add') return <EntryForm type={mode.type} onClose={onClose} />
  if (entry) return <EntryForm type={entry.amount < 0 ? 'expense' : 'income'} entry={entry} onClose={onClose} />

  /** Asks the server for the entry again after a failure. */
  function retry() {
    setError(null)
    setAttempt((count) => count + 1)
  }

  return (
    <Sheet label="Edit entry" onClose={onClose}>
      <Screen title="Edit entry" headline="One moment." trailing="Edit entry">
        {error ? <ErrorState message={errorMessage(error)} onRetry={retry} /> : <LoadingState text="Loading the entry…" />}
      </Screen>
    </Sheet>
  )
}
