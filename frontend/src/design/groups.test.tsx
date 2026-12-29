//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Columns, RowGroup, RuledStack, SectionLabel, Slip } from './groups'

describe('SectionLabel', () => {
  it('is a heading, with something at the end of its line when given', () => {
    render(<SectionLabel trailing={<a href="/reports">All reports</a>}>Where it went</SectionLabel>)
    expect(screen.getByRole('heading', { level: 2, name: 'Where it went' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'All reports' })).toBeInTheDocument()
  })

  it('stands alone when nothing follows it', () => {
    const { container } = render(<SectionLabel>Where it went</SectionLabel>)
    expect(container.firstElementChild?.children).toHaveLength(1)
  })
})

describe('RowGroup', () => {
  it('draws its rows in order, each in a row of its own', () => {
    const { container } = render(
      <RowGroup>
        <p>Rent</p>
        <p>Flour</p>
        <p>Sugar</p>
      </RowGroup>,
    )
    const rows = [...(container.querySelector('section > div')?.children ?? [])]
    expect(rows.map((row) => row.textContent)).toEqual(['Rent', 'Flour', 'Sugar'])
  })

  it('has no heading unless it is given a title', () => {
    render(
      <RowGroup detail="2026" trailing={<button type="button">Edit</button>}>
        <p>Rent</p>
      </RowGroup>,
    )
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.queryByText('2026')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('shows its title, the quiet word after it and what stands at the end', () => {
    render(
      <RowGroup title="December" detail="2026" trailing={<button type="button">Edit</button>}>
        <p>Rent</p>
      </RowGroup>,
    )
    expect(screen.getByRole('heading', { level: 2, name: 'December' })).toBeInTheDocument()
    expect(screen.getByText('2026')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument()
  })

  it('marks the heading of the group that matters now', () => {
    const { rerender } = render(
      <RowGroup title="December">
        <p>Rent</p>
      </RowGroup>,
    )
    const heading = screen.getByRole('heading', { name: 'December' })
    expect(heading.querySelector('[aria-hidden="true"]')).toBeNull()
    rerender(
      <RowGroup title="December" current>
        <p>Rent</p>
      </RowGroup>,
    )
    expect(heading.querySelector('[aria-hidden="true"]')).not.toBeNull()
  })

  it('leaves out rows that are not there', () => {
    const { container } = render(
      <RowGroup>
        <p>Rent</p>
        {null}
        {false}
        {undefined}
        <p>Sugar</p>
      </RowGroup>,
    )
    expect(container.querySelector('section > div')?.children).toHaveLength(2)
  })
})

describe('RuledStack', () => {
  it('draws each child in a row of its own and leaves out the missing ones', () => {
    const { container } = render(
      <RuledStack>
        <label>Name</label>
        {null}
        <label>Email</label>
      </RuledStack>,
    )
    const rows = [...(container.firstElementChild?.children ?? [])]
    expect(rows.map((row) => row.textContent)).toEqual(['Name', 'Email'])
  })
})

describe('Slip', () => {
  it('shows its content, with a small label on top when given one', () => {
    const { rerender } = render(<Slip>Receipts are read within a day.</Slip>)
    expect(screen.getByText('Receipts are read within a day.')).toBeInTheDocument()
    expect(screen.queryByText('Note')).toBeNull()
    rerender(<Slip label="Note">Receipts are read within a day.</Slip>)
    expect(screen.getByText('Note')).toBeInTheDocument()
  })
})

describe('Columns', () => {
  it('holds its children side by side in one grid', () => {
    const { container } = render(
      <Columns>
        <section>Income</section>
        <section>Expenses</section>
      </Columns>,
    )
    const grid = container.firstElementChild as HTMLElement
    expect([...grid.children].map((child) => child.textContent)).toEqual(['Income', 'Expenses'])
  })
})
