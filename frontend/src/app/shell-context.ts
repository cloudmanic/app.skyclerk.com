//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { createContext, useContext } from 'react'

/** Whether an entry is money in or money out. */
export type EntryType = 'income' | 'expense'

/** What the entry editor is doing: adding a new entry of a type, or changing the one with an id. */
export type EditorMode = { kind: 'add'; type: EntryType } | { kind: 'edit'; id: number }

/** The sheet that is open above the page, if any. */
export type ShellSheet = { kind: 'add-chooser' } | { kind: 'entry-editor'; mode: EditorMode } | { kind: 'snap-receipt' }

/** What any screen can ask the app's frame to do. */
export interface Shell {
  /** The sheet that is open now. */
  sheet: ShellSheet | null
  /** Asks what to add: income, an expense or a receipt. */
  openAddChooser: () => void
  /** Opens the editor for a new entry. */
  addEntry: (type: EntryType) => void
  /** Opens the editor for an entry that exists. */
  editEntry: (id: number) => void
  /** Opens the sheet that takes a receipt. */
  snapReceipt: () => void
  /** Closes the open sheet. */
  closeSheet: () => void
}

/** A frame that does nothing, for a screen drawn on its own, as in a test. */
const idle: Shell = { sheet: null, openAddChooser() {}, addEntry() {}, editEntry() {}, snapReceipt() {}, closeSheet() {} }

export const ShellContext = createContext<Shell>(idle)

/**
 * The app's frame: opens the sheets that add and edit entries from any screen.
 */
export function useShell(): Shell {
  return useContext(ShellContext)
}
