//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { saveBlob } from './api'

/** One value of a CSV file. */
export type CsvCell = string | number | null | undefined

/**
 * Writes one value the way spreadsheets read it. A value that starts with a formula character gets a
 * leading apostrophe, so a contact named "=SUM(A1)" cannot run as a formula in someone's spreadsheet.
 */
export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/**
 * Builds the text of a CSV file from rows of values.
 */
export function toCsv(rows: CsvCell[][]): string {
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n')
}

/**
 * Saves rows as a CSV file. The file starts with a byte-order mark so Excel reads accents and currency signs right.
 */
export function downloadCsv(filename: string, rows: CsvCell[][]) {
  saveBlob(new Blob(['\uFEFF', toCsv(rows)], { type: 'text/csv;charset=utf-8' }), filename.endsWith('.csv') ? filename : `${filename}.csv`)
}
