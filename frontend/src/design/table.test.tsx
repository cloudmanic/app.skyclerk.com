//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../test/render'
import { Menu } from './menu'
import { DataTable, type Column, type DataTableProps, type TableSort } from './table'

interface Project {
  id: number
  name: string
  hours: string
  unbilled: string
}

const PROJECTS: Project[] = [
  { id: 1, name: 'Website refresh', hours: '42.50', unbilled: '$4,037.50' },
  { id: 2, name: 'Brand guide', hours: '11.25', unbilled: '$1,068.75' },
]

const onEdit = vi.fn()

const COLUMNS: Column<Project>[] = [
  { id: 'name', title: 'Project', sortable: true, cell: (project) => project.name },
  { id: 'hours', title: 'Hours', align: 'right', sortable: true, cell: (project) => project.hours, total: <span className="t-money">53.75</span> },
  { id: 'unbilled', title: 'Unbilled', align: 'right', cell: (project) => project.unbilled, total: '$5,106.25', width: '120px' },
  {
    id: 'menu',
    title: 'Actions',
    hidesTitle: true,
    align: 'right',
    cell: (project) => <Menu label={`More for ${project.name}`} items={[{ id: 'edit', label: 'Edit', onSelect: () => onEdit(project.id) }]} />,
  },
]

/** Draws the table of projects with the props a test adds. */
function draw(props: Partial<DataTableProps<Project>> = {}) {
  return renderScreen(<DataTable label="Projects" columns={COLUMNS} rows={PROJECTS} rowKey={(project) => project.id} rowLabel={(project) => project.name} {...props} />, { route: '/projects' })
}

/** Returns the words of each cell of a row. */
const words = (row: HTMLElement) => [...row.children].map((cell) => cell.textContent)

describe('DataTable', () => {
  it('is a named table with its titles, rows and totals', () => {
    draw({ totalTitle: 'Total' })
    const table = screen.getByRole('table', { name: 'Projects' })
    expect(within(table).getAllByRole('columnheader').map((title) => title.textContent)).toEqual(['Project', 'Hours', 'Unbilled', 'Actions'])
    for (const title of within(table).getAllByRole('columnheader')) expect(title).toHaveAttribute('scope', 'col')
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(4)
    expect(words(rows[1])).toEqual(['Website refresh', '42.50', '$4,037.50', ''])
    expect(words(rows[3])).toEqual(['Total', '53.75', '$5,106.25', ''])
    expect(rows[3].closest('tfoot')).not.toBeNull()
    expect(screen.getByRole('rowheader', { name: 'Total' })).toBeInTheDocument()
  })

  it('draws names, figures and the total of money in their own type', () => {
    draw({ totalTitle: 'Total' })
    expect(screen.getByText('Website refresh')).toHaveClass('t-name', 'truncate')
    expect(screen.getByRole('cell', { name: '42.50' })).toHaveClass('t-money', 'text-right')
    expect(screen.getByText('$5,106.25')).toHaveClass('t-money-big')
    expect(screen.getByText('53.75')).not.toHaveClass('t-money-big')
  })

  it('has no totals unless it is asked for them', () => {
    draw()
    expect(screen.queryByText('$5,106.25')).toBeNull()
    expect(document.querySelector('tfoot')).toBeNull()
  })

  it('keeps the titles and shows what it is given when it has no rows, without totals', () => {
    draw({ rows: [], totalTitle: 'Total', empty: <p>No projects yet</p> })
    expect(screen.getByRole('columnheader', { name: 'Project' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'No projects yet' })).toHaveAttribute('colspan', '4')
    expect(screen.queryByText('Total')).toBeNull()
  })

  it('draws only its titles when it has no rows and nothing to say about it', () => {
    draw({ rows: [] })
    expect(screen.getAllByRole('row')).toHaveLength(1)
  })

  it('puts the last row across all columns, after the rows and before the totals', () => {
    draw({ totalTitle: 'Total', lastRow: <button type="button">Add a project</button> })
    const rows = screen.getAllByRole('row')
    expect(rows.map((row) => row.children[0].textContent)).toEqual(['Project', 'Website refresh', 'Brand guide', 'Add a project', 'Total'])
    expect(rows[3].children).toHaveLength(1)
    expect(rows[3].children[0]).toHaveAttribute('colspan', '4')
    expect(rows[3].closest('tbody')).not.toBeNull()
  })

  it('draws one line between the rows, the last row and the totals', () => {
    const { rerender } = draw({ totalTitle: 'Total' })
    /** Says for each row between the titles and the totals if it has a line under it. */
    const lines = () => [...document.querySelectorAll('tbody tr')].map((row) => row.children[0].classList.contains('border-b'))
    expect(lines()).toEqual([true, false])
    rerender(<DataTable label="Projects" columns={COLUMNS} rows={PROJECTS} rowKey={(project) => project.id} totalTitle="Total" lastRow="Add a project" />)
    expect(lines()).toEqual([true, true, false])
    rerender(<DataTable label="Projects" columns={COLUMNS} rows={PROJECTS} rowKey={(project) => project.id} lastRow="Add a project" />)
    expect(lines()).toEqual([true, true, true])
  })

  it('has the last row without other rows too, after what it says about having none', () => {
    draw({ rows: [], empty: <p>No projects yet</p>, lastRow: <button type="button">Add a project</button> })
    expect(screen.getAllByRole('row').map((row) => row.textContent)).toEqual(['ProjectHoursUnbilledActions', 'No projects yet', 'Add a project'])
  })

  it('opens a row by a press on its name, and by Enter', async () => {
    const onRowPress = vi.fn()
    const { user } = draw({ onRowPress })
    await user.click(screen.getByRole('button', { name: 'Brand guide' }))
    expect(onRowPress).toHaveBeenCalledExactlyOnceWith(PROJECTS[1])
    await user.keyboard('{Enter}')
    expect(onRowPress).toHaveBeenCalledTimes(2)
  })

  it('stretches the press target over the row, with the other buttons above it', () => {
    draw({ onRowPress: () => {} })
    const target = screen.getByRole('button', { name: 'Brand guide' })
    expect(target).toHaveClass('after:absolute', 'after:inset-0')
    expect(target.closest('tr')).toHaveClass('relative', 'hover:bg-rule/60')
    expect(screen.getByRole('button', { name: 'More for Brand guide' }).closest('td')?.className).toContain('z-10')
  })

  it('does not open the row when its menu is pressed or used', async () => {
    const onRowPress = vi.fn()
    const { user } = draw({ onRowPress })
    await user.click(screen.getByRole('button', { name: 'More for Website refresh' }))
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }))
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(1)
    expect(onRowPress).not.toHaveBeenCalled()
  })

  it('makes each row a named link', async () => {
    const { user, location } = draw({ rowTo: (project) => `/projects/${project.id}` })
    const link = screen.getByRole('link', { name: 'Brand guide' })
    expect(link).toHaveAttribute('href', '/projects/2')
    expect(link).toHaveClass('after:absolute')
    await user.click(link)
    expect(location()).toBe('/projects/2')
  })

  it('has rows that cannot be pressed when nothing would happen', () => {
    draw()
    expect(screen.queryByRole('button', { name: 'Brand guide' })).toBeNull()
    expect(screen.getByText('Brand guide').closest('tr')).not.toHaveClass('hover:bg-rule/60')
  })

  it('asks for a new column upward and turns the sorted column around', async () => {
    const onSort = vi.fn()
    const sort: TableSort = { id: 'name', direction: 'asc' }
    const { user, unmount } = draw({ sort, onSort })
    await user.click(screen.getByRole('button', { name: 'Hours' }))
    expect(onSort).toHaveBeenLastCalledWith({ id: 'hours', direction: 'asc' })
    await user.click(screen.getByRole('button', { name: 'Project' }))
    expect(onSort).toHaveBeenLastCalledWith({ id: 'name', direction: 'desc' })
    unmount()

    draw({ sort: { id: 'name', direction: 'desc' }, onSort })
    await user.click(screen.getByRole('button', { name: 'Project' }))
    expect(onSort).toHaveBeenLastCalledWith({ id: 'name', direction: 'asc' })
  })

  it('leaves the order of the rows to the screen', () => {
    draw({ sort: { id: 'name', direction: 'asc' }, onSort: () => {} })
    expect(screen.getAllByRole('row').slice(1).map((row) => row.firstChild?.textContent)).toEqual(['Website refresh', 'Brand guide'])
  })

  it('says which column is sorted, on that title only', () => {
    const { unmount } = draw({ sort: { id: 'hours', direction: 'asc' } })
    expect(screen.getByRole('columnheader', { name: 'Hours' })).toHaveAttribute('aria-sort', 'ascending')
    expect(screen.getByRole('columnheader', { name: 'Project' })).not.toHaveAttribute('aria-sort')
    expect(screen.getByRole('columnheader', { name: 'Hours' }).querySelector('.lucide-chevron-down')).not.toBeNull()
    expect(screen.getByRole('columnheader', { name: 'Project' }).querySelector('svg')).toBeNull()
    unmount()
    draw({ sort: { id: 'hours', direction: 'desc' } })
    expect(screen.getByRole('columnheader', { name: 'Hours' })).toHaveAttribute('aria-sort', 'descending')
    expect(screen.getByRole('columnheader', { name: 'Hours' }).querySelector('.lucide-chevron-up')).not.toBeNull()
  })

  it('makes a button only of a title that can be sorted', () => {
    draw()
    expect(screen.queryByRole('button', { name: 'Unbilled' })).toBeNull()
  })

  it('goes with Tab through the titles, then row by row, first the row and then its menu', async () => {
    const { user } = draw({ onRowPress: () => {} })
    const order: (string | null)[] = []
    for (let at = 0; at < 6; at++) {
      await user.tab()
      order.push(document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? null)
    }
    expect(order).toEqual(['Project', 'Hours', 'Website refresh', 'More for Website refresh', 'Brand guide', 'More for Brand guide'])
  })

  it('keeps its titles in view unless it is told not to', () => {
    const { unmount } = draw()
    expect(screen.getByRole('columnheader', { name: 'Project' })).toHaveClass('sticky', 'bg-paper')
    unmount()
    draw({ sticky: false })
    expect(screen.getByRole('columnheader', { name: 'Project' })).not.toHaveClass('sticky')
  })

  it('leaves a column out of every part of a narrow table, and gives a column its width', () => {
    draw({ columns: [COLUMNS[0], { ...COLUMNS[1], hidesWhenNarrow: true }, COLUMNS[2]], totalTitle: 'Total' })
    for (const row of screen.getAllByRole('row')) expect(row.children[1]).toHaveClass('max-lg:hidden')
    expect(screen.getByRole('columnheader', { name: 'Unbilled' })).toHaveStyle({ width: '120px' })
  })

  it('lets a column with a width of its own be narrower than words need', () => {
    draw({ columns: [{ id: 'dot', title: 'State', hidesTitle: true, width: '40px', cell: () => <i data-testid="dot" /> }, { id: 'name', title: 'Project', cell: (project) => project.name }] })
    expect(screen.getAllByTestId('dot')[0].closest('td')?.firstElementChild?.className).not.toContain('min-w-[')
    expect(screen.getByRole('cell', { name: 'Brand guide' }).firstElementChild).toHaveClass('min-w-24')
  })

  it('scrolls inside its own box only while it is too wide', () => {
    let measure = () => {}
    let width = 500
    vi.stubGlobal(
      'ResizeObserver',
      class {
        /** Keeps the callback, so that the test can say that a size changed. */
        constructor(callback: () => void) {
          measure = callback
        }
        observe() {}
        disconnect() {}
      },
    )
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => width)
    draw()
    const box = screen.getByRole('table').parentElement
    expect(box).toHaveClass('overflow-x-auto')
    width = 400
    act(() => measure())
    expect(box).not.toHaveClass('overflow-x-auto')
  })
})

describe('DataTable with cells on a second line', () => {
  const STACKED: Column<Project>[] = [
    { id: 'name', title: 'Task', cell: (project) => project.name },
    { id: 'billable', title: 'Billable', width: '80px', align: 'right', cell: () => 'on' },
    { id: 'hours', title: 'Hours', align: 'right', width: '120px', stacks: true, cell: (project) => (project.id === 2 ? null : project.hours), total: '53.75' },
  ]

  it('puts the title in front of such a cell where there is little room, and leaves an empty one out', () => {
    draw({ columns: STACKED, totalTitle: 'Total' })
    const [, first, second, total] = screen.getAllByRole('row')
    const cell = within(first).getByText('42.50').closest('td') as HTMLElement
    expect(cell).toHaveClass('@max-[480px]:flex')
    expect(within(cell).getByText('Hours')).toHaveClass('@min-[480px]:hidden')
    expect(within(cell).getByText('Hours')).toHaveAttribute('aria-hidden', 'true')
    expect(second.lastElementChild).toHaveClass('@max-[480px]:hidden')
    expect(total.lastElementChild).toHaveClass('@max-[480px]:block')
    expect(total.children[1]).toHaveClass('@max-[480px]:hidden')
  })

  it('stays a table to a screen reader, also where it is drawn as boxes', () => {
    draw({ columns: STACKED, totalTitle: 'Total', lastRow: 'Add one' })
    const table = screen.getByRole('table', { name: 'Projects' })
    expect(table).toHaveAttribute('role', 'table')
    for (const row of table.querySelectorAll('tr')) expect(row).toHaveAttribute('role', 'row')
    for (const cell of table.querySelectorAll('td')) expect(cell).toHaveAttribute('role', 'cell')
    expect(within(table).getAllByRole('columnheader')).toHaveLength(3)
  })

  it('changes nothing for a table without them', () => {
    draw()
    const table = screen.getByRole('table', { name: 'Projects' })
    expect(table).not.toHaveAttribute('role')
    expect(table.querySelectorAll('[class*="@max-"]')).toHaveLength(0)
  })
})
