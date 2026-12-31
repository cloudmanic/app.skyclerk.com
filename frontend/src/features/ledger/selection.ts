//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

/** The ids of the rows ticked for deleting. */
export type Selection = ReadonlySet<number>

/** Anything with an id, such as an entry. */
interface Row {
  id: number
}

/**
 * Ticks a row, or unticks it when it is ticked.
 */
export function toggleRow(selection: Selection, id: number): Selection {
  const next = new Set(selection)
  if (!next.delete(id)) next.add(id)
  return next
}

/**
 * Says whether every row on screen is ticked.
 */
export function hasAll(selection: Selection, rows: Row[]): boolean {
  return rows.length > 0 && rows.every((row) => selection.has(row.id))
}

/**
 * Ticks every row on screen, or none when they all are.
 */
export function toggleAll(selection: Selection, rows: Row[]): Selection {
  return hasAll(selection, rows) ? new Set() : new Set(rows.map((row) => row.id))
}

/**
 * Drops ticks of rows that are no longer listed, so nothing out of sight is ever deleted. Returns the
 * same set when nothing changed, so a screen can tell.
 */
export function keepListed(selection: Selection, rows: Row[]): Selection {
  const listed = new Set(rows.map((row) => row.id))
  const kept = [...selection].filter((id) => listed.has(id))
  return kept.length === selection.size ? selection : new Set(kept)
}

/**
 * Returns the ticked ids in the order their rows are listed.
 */
export function selectedIds(selection: Selection, rows: Row[]): number[] {
  return rows.map((row) => row.id).filter((id) => selection.has(id))
}

/**
 * "1 ledger entry", "3 ledger entries".
 */
export function entriesPhrase(count: number): string {
  return count === 1 ? '1 ledger entry' : `${count.toLocaleString('en-US')} ledger entries`
}
