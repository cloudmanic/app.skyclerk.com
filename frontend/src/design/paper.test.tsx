//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { MoneyFormatContext, type MoneyFormat } from '../lib/money'
import { LineTable, Paper, PrintedPaper, type DocumentLine, type DocumentTotal } from './paper'

const LINES: DocumentLine[] = [
  { id: 1, title: 'Design', detail: 'Home page\nTwo inner pages', quantity: 12.5, unit_price_cents: 9500, amount_cents: 118750 },
  { id: 2, title: 'Development', quantity: 8, unit_price_cents: 11000, amount_cents: 88000 },
]

const TOTALS: DocumentTotal[] = [
  { label: 'Subtotal', amount_cents: 206750 },
  { label: 'Discount (10%)', amount_cents: -20675 },
  { label: 'Total', amount_cents: 186075, strong: true },
]

/** Draws a part in the money of a document. */
function draw(ui: ReactNode, format?: MoneyFormat) {
  return render(format ? <MoneyFormatContext.Provider value={format}>{ui}</MoneyFormatContext.Provider> : ui)
}

/** Returns the text of every cell of a row. */
function cells(row: HTMLElement): (string | null)[] {
  return [...row.children].map((cell) => cell.textContent)
}

/** Returns the sums as "label: amount". */
function sums(): string[] {
  return screen.getAllByRole('term').map((term) => `${term.textContent}: ${term.nextElementSibling?.textContent}`)
}

describe('Paper', () => {
  it('is an article with a name, and takes more classes', () => {
    render(
      <Paper label="Invoice HS-0042" className="mt-9">
        Hello
      </Paper>,
    )
    const sheet = screen.getByRole('article', { name: 'Invoice HS-0042' })
    expect(sheet).toHaveTextContent('Hello')
    expect(sheet).toHaveClass('mt-9')
  })

  it('is light in every mode', () => {
    render(<Paper label="Invoice">Hello</Paper>)
    expect(screen.getByRole('article')).toHaveClass('scheme-light', 'surface-paper', '!bg-sheet')
  })

  it('has no edge, no ground and no space around it on real paper', () => {
    render(<Paper label="Invoice">Hello</Paper>)
    expect(screen.getByRole('article')).toHaveClass('print:max-w-none', 'print:border-0', 'print:!bg-transparent', 'print:p-0')
  })
})

describe('PrintedPaper', () => {
  it('draws the sheet outside the app, for paper only', () => {
    const { container, unmount } = render(<PrintedPaper label="Invoice HS-0042">Hello</PrintedPaper>)
    const sheet = document.querySelector<HTMLElement>('body > [data-print-sheet]')
    expect(container).toBeEmptyDOMElement()
    expect(sheet).toHaveClass('hidden', 'print:block')
    expect(sheet?.querySelector('article')).toHaveAccessibleName('Invoice HS-0042')
    expect(sheet?.querySelector('article')).toHaveClass('scheme-light')
    expect(sheet).toHaveTextContent('Hello')
    unmount()
    expect(document.querySelector('[data-print-sheet]')).toBeNull()
  })
})

describe('LineTable', () => {
  it('is a table with a title over each column', () => {
    draw(<LineTable lines={LINES} totals={TOTALS} />)
    expect(screen.getAllByRole('columnheader').map((title) => title.textContent)).toEqual(['What for', 'Qty', 'Price', 'Amount'])
    expect(screen.getAllByRole('row')).toHaveLength(3)
  })

  it('can name the quantities', () => {
    draw(<LineTable lines={LINES} totals={TOTALS} quantityTitle="Hours" />)
    expect(screen.getByRole('columnheader', { name: 'Hours' })).toBeInTheDocument()
  })

  it('writes the quantity with two places and the money with its currency', () => {
    draw(<LineTable lines={LINES} totals={TOTALS} />)
    const [, design, development] = screen.getAllByRole('row')
    expect(cells(design).slice(1)).toEqual(['12.50', '$95.00', '$1,187.50'])
    expect(cells(development).slice(1)).toEqual(['8.00', '$110.00', '$880.00'])
  })

  it('has the quantity and the price under the title for a phone', () => {
    draw(<LineTable lines={LINES} totals={TOTALS} />)
    expect(screen.getByText('12.50 × $95.00')).toHaveClass('md:hidden')
    expect(screen.getByRole('cell', { name: '12.50' })).toHaveClass('max-md:hidden')
    expect(screen.getByRole('cell', { name: '$95.00' })).toHaveClass('max-md:hidden')
  })

  it('shows the amounts of the server, also when they do not add up', () => {
    draw(<LineTable lines={[{ id: 1, title: 'Design', quantity: 2, unit_price_cents: 1000, amount_cents: 1999 }]} totals={[{ label: 'Total', amount_cents: 5000, strong: true }]} />)
    expect(screen.getByRole('cell', { name: '$19.99' })).toBeInTheDocument()
    expect(sums()).toEqual(['Total: $50.00'])
  })

  it('lists the sums, with a true minus on a discount', () => {
    draw(<LineTable lines={LINES} totals={TOTALS} />)
    expect(sums()).toEqual(['Subtotal: $2,067.50', 'Discount (10%): \u2212$206.75', 'Total: $1,860.75'])
  })

  it('marks only the amount that matters', () => {
    draw(<LineTable lines={LINES} totals={TOTALS} />)
    const marked = screen.getAllByRole('definition').filter((amount) => amount.querySelector('[aria-hidden]'))
    expect(marked.map((amount) => amount.textContent)).toEqual(['$1,860.75'])
  })

  it('follows the money and the numbers of the document', () => {
    draw(<LineTable lines={LINES} totals={TOTALS} />, { currency: 'EUR', locale: 'de-DE' })
    expect(cells(screen.getAllByRole('row')[1]).slice(1)).toEqual(['12,50', '95,00\u00a0€', '1.187,50\u00a0€'])
  })

  it('keeps the line breaks of a detail', () => {
    draw(<LineTable lines={LINES} totals={TOTALS} />)
    const detail = screen.getByText(/Home page/)
    expect(detail.textContent).toBe('Home page\nTwo inner pages')
    expect(detail).toHaveClass('whitespace-pre-line')
  })

  it('says so when there is nothing on it', () => {
    draw(<LineTable lines={[]} totals={[]} />)
    expect(within(screen.getByRole('table')).getByText('Nothing on this yet.')).toHaveAttribute('colspan', '4')
    expect(screen.queryByRole('term')).toBeNull()
  })

  it('keeps the sums in a narrow column at the right', () => {
    draw(<LineTable lines={LINES} totals={TOTALS} />)
    expect(screen.getAllByRole('term')[0].closest('dl')).toHaveClass('ml-auto', 'max-w-[320px]')
  })

  it('repeats the titles on every printed page, which needs titles that do not break', () => {
    draw(<LineTable lines={LINES} totals={TOTALS} />)
    expect(screen.getAllByRole('rowgroup')[0]).toHaveClass('break-inside-avoid')
  })

  it('does not break a line over two printed pages', () => {
    draw(<LineTable lines={LINES} totals={TOTALS} />)
    for (const row of screen.getAllByRole('row').slice(1)) expect(row).toHaveClass('break-inside-avoid')
  })
})
