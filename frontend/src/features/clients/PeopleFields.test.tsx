//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { peopleDrafts, type PeopleProblems, type PersonDraft } from './people'
import { PeopleFields } from './PeopleFields'
import { LEO, MAY } from './testData'

const ANA = { name: 'Acme Studio', first_name: 'Ana', last_name: 'Ruiz', email: 'ana@example.com' }

/** Draws the rows the way the form does, and reports every change. */
function renderPeople({ contact = ANA, start = peopleDrafts([LEO, MAY]), problems = {} as PeopleProblems } = {}) {
  const onChange = vi.fn<(people: PersonDraft[]) => void>()
  /** Holds the rows. */
  function Held() {
    const [people, setPeople] = useState<PersonDraft[]>(start)
    return (
      <PeopleFields
        contact={contact}
        people={people}
        problems={problems}
        onChange={(next) => {
          setPeople(next)
          onChange(next)
        }}
      />
    )
  }
  render(<Held />)
  return { onChange, people: () => onChange.mock.lastCall?.[0] }
}

describe('PeopleFields', () => {
  it('has the contact first, without a way to switch it off or remove it', () => {
    renderPeople({ start: [] })
    expect(screen.getByText('Ana Ruiz')).toBeInTheDocument()
    expect(screen.getByText('ana@example.com · from the contact above')).toBeInTheDocument()
    expect(screen.getByText('Always gets invoices')).toBeInTheDocument()
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull()
  })

  it('asks for an email above when the contact has none', () => {
    renderPeople({ contact: { ...ANA, first_name: '', last_name: '', email: ' ' }, start: [] })
    expect(screen.getByText('Acme Studio')).toBeInTheDocument()
    expect(screen.getByText('Add an email above to send them invoices.')).toBeInTheDocument()
    expect(screen.queryByText('Always gets invoices')).toBeNull()
  })

  it('has a row for each person, and changes only what is typed in', async () => {
    const { people } = renderPeople()
    const row = within(screen.getByRole('group', { name: 'Leo Park' }))
    expect(row.getByLabelText('Email')).toHaveValue('leo@example.com')
    expect(row.getByRole('switch', { name: 'Gets invoices' })).toBeChecked()
    await userEvent.click(row.getByText('Gets invoices'))
    expect(people()).toEqual([{ ...peopleDrafts([LEO])[0], invoice_to: false }, peopleDrafts([MAY])[0]])
    await userEvent.type(row.getByLabelText('Title'), '!')
    expect(people()?.[0]).toMatchObject({ title: 'Accounts!', phone: '555-0100', invoice_to: false })
  })

  it('puts the cursor in the first name of a new row', async () => {
    const { people } = renderPeople()
    await userEvent.click(screen.getByTestId('add-person'))
    const row = within(screen.getByRole('group', { name: 'New person' }))
    expect(row.getByLabelText('First name')).toHaveFocus()
    expect(row.getByRole('switch', { name: 'Gets invoices' })).toBeChecked()
    await userEvent.keyboard('Kim')
    expect(people()?.[2]).toMatchObject({ id: null, first_name: 'Kim' })
  })

  it('moves the keyboard to the next row after a removal, and to the Add button after the last one', async () => {
    const { people } = renderPeople()
    await userEvent.click(screen.getByRole('button', { name: 'Remove Leo Park' }))
    expect(people()?.map((person) => person.id)).toEqual([8])
    expect(within(screen.getByRole('group', { name: 'May Lin' })).getByLabelText('First name')).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: 'Remove May Lin' }))
    expect(people()).toEqual([])
    expect(screen.getByTestId('add-person')).toHaveFocus()
  })

  it('shows a message under the field of its row', () => {
    renderPeople({ problems: { 'person-8': { field: 'email', text: 'Add an email to send invoices to this person.' } } })
    const row = within(screen.getByRole('group', { name: 'May Lin' }))
    expect(row.getByLabelText('Email')).toHaveAccessibleDescription('Add an email to send invoices to this person.')
    expect(row.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')
    expect(within(screen.getByRole('group', { name: 'Leo Park' })).queryByRole('alert')).toBeNull()
  })

  it('shows that the people load, and a way to try again when they did not', async () => {
    const onRetry = vi.fn()
    const { rerender } = render(<PeopleFields contact={ANA} people={undefined} problems={{}} onChange={() => {}} />)
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument()
    expect(screen.queryByTestId('add-person')).toBeNull()
    rerender(<PeopleFields contact={ANA} people={undefined} problems={{}} onChange={() => {}} onRetry={onRetry} />)
    expect(screen.getByText('These did not load.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})
