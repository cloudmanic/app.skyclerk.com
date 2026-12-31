//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it, vi } from 'vitest'
import { csvCell, downloadCsv, toCsv, type CsvCell } from './csv'

/** Saves rows as a file with the browser's download stubbed out, and returns the file and the name it was saved under. */
function download(filename: string, rows: CsvCell[][]): { file: Blob; name: string } {
  let file: Blob | null = null
  let name = ''
  vi.spyOn(URL, 'createObjectURL').mockImplementation((made) => {
    file = made as Blob
    return 'blob:skyclerk-test'
  })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    name = this.download
  })
  downloadCsv(filename, rows)
  if (!file) throw new Error('No file was handed to the browser.')
  return { file, name }
}

describe('csvCell', () => {
  it('writes nothing for a missing value', () => {
    expect(csvCell(null)).toBe('')
    expect(csvCell(undefined)).toBe('')
    expect(csvCell('')).toBe('')
  })

  it('writes a number as it is, also below zero', () => {
    expect(csvCell(12.5)).toBe('12.5')
    expect(csvCell(0)).toBe('0')
    expect(csvCell(-45.1)).toBe('-45.1')
  })

  it('writes nothing for a number that is not one', () => {
    expect(csvCell(Number.NaN)).toBe('')
    expect(csvCell(Number.POSITIVE_INFINITY)).toBe('')
  })

  it('writes plain text as it is', () => {
    expect(csvCell('Hilltop Bakery')).toBe('Hilltop Bakery')
    expect(csvCell("O'Brien")).toBe("O'Brien")
  })

  it('puts quotes around text with a comma, a quote or a line break in it', () => {
    expect(csvCell('Baker, Jane')).toBe('"Baker, Jane"')
    expect(csvCell('The "best" bakery')).toBe('"The ""best"" bakery"')
    expect(csvCell('line one\nline two')).toBe('"line one\nline two"')
    expect(csvCell('line one\r\nline two')).toBe('"line one\r\nline two"')
  })

  it.each(['=SUM(A1:A9)', '+1+1', '-2+3', '@SUM(A1)', '\t=1+1'])('stops %j from running as a formula in a spreadsheet', (text) => {
    expect(csvCell(text)).toBe(`'${text}`)
  })

  it('guards a formula and quotes it when it needs both', () => {
    expect(csvCell('=HYPERLINK("http://evil.example","Click")')).toBe('"\'=HYPERLINK(""http://evil.example"",""Click"")"')
    expect(csvCell('\r=1+1')).toBe('"\'\r=1+1"')
  })

  it('leaves a formula character alone when it is not at the front', () => {
    expect(csvCell('a=b')).toBe('a=b')
    expect(csvCell('jane@example.com')).toBe('jane@example.com')
    expect(csvCell('555-1234')).toBe('555-1234')
  })
})

describe('toCsv', () => {
  it('writes a line for each row, with the line ending spreadsheets expect', () => {
    expect(
      toCsv([
        ['Date', 'Contact', 'Amount'],
        ['2026-12-23', 'Baker, Jane', -12.5],
        ['2026-12-24', null, 100],
      ]),
    ).toBe('Date,Contact,Amount\r\n2026-12-23,"Baker, Jane",-12.5\r\n2026-12-24,,100')
  })

  it('writes nothing for no rows, and keeps an empty row as an empty line', () => {
    expect(toCsv([])).toBe('')
    expect(toCsv([['a'], [], ['b']])).toBe('a\r\n\r\nb')
  })
})

describe('downloadCsv', () => {
  it('saves the rows as a CSV file', async () => {
    const { file, name } = download('ledger.csv', [
      ['Contact', 'Amount'],
      ['Café Ünique', 4.5],
    ])
    expect(name).toBe('ledger.csv')
    expect(file.type).toBe('text/csv;charset=utf-8')
    expect(await file.text()).toContain('Contact,Amount\r\nCafé Ünique,4.5')
  })

  it('starts the file with a byte-order mark, so Excel reads accents right', async () => {
    const { file } = download('ledger.csv', [['€']])
    const bytes = new Uint8Array(await file.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)).toBe('\uFEFF€')
  })

  it('adds the .csv ending when the name has none', () => {
    expect(download('skyclerk-ledger', [['a']]).name).toBe('skyclerk-ledger.csv')
    expect(download('report.2026', [['a']]).name).toBe('report.2026.csv')
    expect(download('ledger.csv', [['a']]).name).toBe('ledger.csv')
  })
})
