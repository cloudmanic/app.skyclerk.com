//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderScreen } from '../../test/render'
import { PartsScreen } from './PartsScreen'

describe('PartsScreen', () => {
  it('sorts the table when a title is pressed', async () => {
    const { user } = renderScreen(<PartsScreen />, { route: '/parts', signedIn: false })
    const table = screen.getByRole('table', { name: 'Projects' })
    /** Returns the hours down the table. */
    const hours = () => within(table).getAllByRole('row').slice(1, -2).map((row) => row.children[2].textContent)
    await user.click(within(table).getByRole('button', { name: 'Hours' }))
    expect(hours()).toEqual(['11.25', '18.00', '27.75', '42.50'])
    await user.click(within(table).getByRole('button', { name: 'Hours' }))
    expect(hours()).toEqual(['42.50', '27.75', '18.00', '11.25'])
  })

  it('tells what was done with a row', async () => {
    const { user } = renderScreen(<PartsScreen />, { route: '/parts', signedIn: false })
    await user.click(screen.getByRole('button', { name: 'Brand guide' }))
    expect(screen.getByText('Opened: Brand guide')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'More for Brand guide' }))
    await user.click(screen.getByRole('menuitem', { name: 'Duplicate' }))
    expect(screen.getByText('duplicate: Brand guide')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add a project' }))
    expect(screen.getByText('Add a project.')).toBeInTheDocument()
  })

  it('shows what the number fields report, in the money of the chosen business', async () => {
    const { user } = renderScreen(<PartsScreen />, { route: '/parts', signedIn: false })
    await user.clear(screen.getByLabelText('Rate'))
    await user.type(screen.getByLabelText('Rate'), '1.005')
    expect(screen.getByTestId('reported')).toHaveTextContent('"rate":101')
    expect(screen.getByTestId('reported')).toHaveTextContent('$1.01')
    await user.click(screen.getByRole('tab', { name: 'Euros' }))
    expect(screen.getByLabelText('Rate')).toHaveValue('95,00')
    expect(screen.getByTestId('reported')).toHaveTextContent('95,00 €')
  })

  it('has fields without a label row, and a row that opens more rows', async () => {
    const { user } = renderScreen(<PartsScreen />, { route: '/parts', signedIn: false })
    await user.type(screen.getByRole('textbox', { name: 'First name' }), 'Leo')
    expect(screen.getByRole('textbox', { name: 'First name' })).toHaveValue('Leo')
    await user.click(screen.getByRole('switch', { name: 'Gets invoices' }))
    expect(screen.getByRole('switch', { name: 'Gets invoices' })).not.toBeChecked()
    await user.type(screen.getByRole('textbox', { name: 'Price' }), '1500')
    await user.tab()
    expect(screen.getByRole('textbox', { name: 'Price' })).toHaveValue('1,500.00')
    await user.click(screen.getByRole('button', { name: /More details/ }))
    await user.type(screen.getByLabelText('Fax'), '555')
    expect(screen.getByLabelText('Fax')).toHaveValue('555')
  })

  it('has a table whose fields follow what is ticked', async () => {
    const { user } = renderScreen(<PartsScreen />, { route: '/parts', signedIn: false })
    const table = screen.getByRole('table', { name: 'Tasks' })
    await user.clear(within(table).getByRole('textbox', { name: 'Hours for Design' }))
    await user.type(within(table).getByRole('textbox', { name: 'Hours for Design' }), '1:30')
    await user.tab()
    expect(within(table).getByRole('textbox', { name: 'Hours for Design' })).toHaveValue('1.50')
    await user.click(within(table).getByRole('switch', { name: 'Design is billable' }))
    expect(within(table).queryByRole('textbox', { name: 'Rate for Design' })).toBeNull()
    await user.click(within(table).getByRole('checkbox', { name: 'Travel' }))
    expect(within(table).getByRole('textbox', { name: 'Hours for Travel' })).toBeInTheDocument()
  })

  it('opens a sheet with a list in it', async () => {
    const { user } = renderScreen(<PartsScreen />, { route: '/parts', signedIn: false })
    await user.click(screen.getByRole('button', { name: 'Open a sheet' }))
    const sheet = screen.getByRole('dialog')
    await user.click(within(sheet).getAllByRole('combobox')[0])
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(sheet).toBeInTheDocument()
  })
})
