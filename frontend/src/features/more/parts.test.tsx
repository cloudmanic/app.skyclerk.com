//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../../test/render'
import { fail, json, mockServer } from '../../test/server'
import { AddRow, FormSection, HeroPerson, LaterChip, LinkRow, listName, LooseText, OwnerOnly, RowAction } from './parts'
import { at, JANE, ME_MEMBER, meRoute, SAM } from './testData'

describe('listName', () => {
  it('uses the full name, and the email of someone without one', () => {
    expect(listName(SAM)).toBe('Sam Ortiz')
    expect(listName({ first_name: ' ', last_name: '', email: 'x@example.com' })).toBe('x@example.com')
    expect(listName(undefined)).toBe('')
    expect(listName(null)).toBe('')
  })
})

describe('LooseText and FormSection', () => {
  it('draw their text, with a heading only when one is given', () => {
    renderScreen(
      <>
        <LooseText>Quiet words</LooseText>
        <FormSection title="Who they are" hint="A hint">
          <span>Line one</span>
        </FormSection>
        <FormSection>
          <span>Line two</span>
        </FormSection>
      </>,
      { signedIn: false },
    )
    expect(screen.getByText('Quiet words')).toBeInTheDocument()
    expect(screen.getAllByRole('heading')).toHaveLength(1)
    expect(screen.getByRole('heading')).toHaveTextContent('Who they are')
    expect(screen.getByText('A hint')).toBeInTheDocument()
    expect(screen.getByText('Line two')).toBeInTheDocument()
  })
})

describe('AddRow and RowAction', () => {
  it('call back on a click', async () => {
    const add = vi.fn()
    const act = vi.fn()
    const { user } = renderScreen(
      <>
        <AddRow title="Add a label" onClick={add} testId="add" />
        <RowAction label="Delete Travel" icon={<span>x</span>} danger onClick={act} />
      </>,
      { signedIn: false },
    )
    await user.click(screen.getByTestId('add'))
    await user.click(screen.getByRole('button', { name: 'Delete Travel' }))
    expect(screen.getByTestId('add')).toHaveTextContent('Add a label')
    expect(add).toHaveBeenCalledTimes(1)
    expect(act).toHaveBeenCalledTimes(1)
  })
})

describe('LinkRow', () => {
  it('opens a web page in a new tab and says so', () => {
    renderScreen(<LinkRow title="Help center" subtitle="Guides" href="https://skyclerk.com/support" testId="row" />, { signedIn: false })
    const row = screen.getByTestId('row')
    expect(row).toHaveAttribute('href', 'https://skyclerk.com/support')
    expect(row).toHaveAttribute('target', '_blank')
    expect(row).toHaveAttribute('rel', 'noreferrer')
    expect(row).toHaveTextContent('Guides')
    expect(row).toHaveTextContent('(opens in a new tab)')
  })

  it('leaves a mail link in this tab', () => {
    renderScreen(<LinkRow title="Email us" href="mailto:help@skyclerk.com" testId="row" />, { signedIn: false })
    const row = screen.getByTestId('row')
    expect(row).not.toHaveAttribute('target')
    expect(row).not.toHaveTextContent('opens in a new tab')
  })
})

describe('HeroPerson and LaterChip', () => {
  it('show the name with its quiet line, and leave an empty line out', () => {
    const { rerender } = renderScreen(<HeroPerson name="Jane Baker" detail="jane@example.com" />, { signedIn: false })
    expect(screen.getByText('Jane Baker')).toBeInTheDocument()
    expect(screen.getByText('jane@example.com')).toBeInTheDocument()
    rerender(<LaterChip>Invoices</LaterChip>)
    expect(screen.getByText('Invoices').tagName).toBe('SPAN')
  })

  it('draws no second line without a detail', () => {
    const { container } = renderScreen(<HeroPerson name="Bluebird Coffee" detail="" big />, { signedIn: false })
    expect(container.querySelectorAll('p')).toHaveLength(1)
  })
})

describe('OwnerOnly', () => {
  it('names the owner once the people have loaded', async () => {
    mockServer({ ...meRoute(ME_MEMBER), [`GET ${at('/users')}`]: json([JANE, SAM]) })
    renderScreen(<OwnerOnly message="The owner looks after the subscription." />)
    expect(screen.getByText('For the owner only')).toBeInTheDocument()
    expect(screen.getByText('The owner looks after the subscription.')).toBeInTheDocument()
    expect(await screen.findByTestId('owner-name')).toHaveTextContent('The owner is Sam Ortiz.')
  })

  it('still explains itself when the people do not load', async () => {
    const server = mockServer({ ...meRoute(ME_MEMBER), [`GET ${at('/users')}`]: fail('No.', 500) })
    renderScreen(<OwnerOnly message="The owner looks after the subscription." />)
    await vi.waitFor(() => expect(server.calls(`GET ${at('/users')}`).length).toBeGreaterThan(0))
    expect(screen.getByText('For the owner only')).toBeInTheDocument()
    expect(screen.queryByTestId('owner-name')).not.toBeInTheDocument()
  })
})
