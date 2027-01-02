//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'
import { Toggle } from '../../design/choices'
import { TextField } from '../../design/fields'
import { AddRow, FormSection } from '../../design/groups'
import { ListRow } from '../../design/rows'
import { SectionState } from '../../design/states'
import type { ContactForm } from '../more/contactForm'
import { personName } from '../more/contactForm'
import { RowAction } from '../more/parts'
import { newPerson, personLabel, type PeopleProblems, type PersonDraft, type PersonField } from './people'

interface PeopleFieldsProps {
  /** The contact above the rows. Their own email gets every invoice. */
  contact: Pick<ContactForm, 'name' | 'first_name' | 'last_name' | 'email'>
  /** The rows, or undefined while they load. */
  people: PersonDraft[] | undefined
  problems: PeopleProblems
  onChange: (people: PersonDraft[]) => void
  /** Loads the people again. Set it when they did not load. */
  onRetry?: () => void
}

/**
 * The people at a client who can get its invoices, each in a row that is typed in place.
 */
export function PeopleFields({ contact, people, problems, onChange, onRetry }: PeopleFieldsProps) {
  const addButton = useRef<HTMLButtonElement>(null)
  const firstFields = useRef(new Map<string, HTMLInputElement>())
  // The row that gets the keyboard once the rows are drawn again. An empty text is the Add button.
  const next = useRef<string | null>(null)
  useEffect(() => {
    if (next.current === null) return
    const field = firstFields.current.get(next.current) ?? addButton.current
    next.current = null
    field?.focus()
  }, [people])

  /** Adds an empty row and puts the cursor in it. */
  function add(rows: PersonDraft[]) {
    const person = newPerson()
    next.current = person.key
    onChange([...rows, person])
  }

  /** Takes a row out. The keyboard goes to the row that takes its place. */
  function remove(rows: PersonDraft[], at: number) {
    next.current = rows[at + 1]?.key ?? ''
    onChange(rows.filter((_, index) => index !== at))
  }

  return (
    <FormSection title="People who get invoices" hint="Everyone here with the switch on is filled in when you send an invoice. You can still change it each time.">
      <ListRow
        title={personName(contact) || contact.name.trim() || 'The contact above'}
        subtitle={contact.email.trim() ? `${contact.email.trim()} · from the contact above` : 'Add an email above to send them invoices.'}
        trailing={contact.email.trim() ? <span className="t-meta shrink-0 text-ink2 lg:mr-[51px]">Always gets invoices</span> : undefined}
      />
      {people?.map((person, at) => (
        <PersonRow
          key={person.key}
          person={person}
          problem={problems[person.key]}
          keepField={(field) => {
            if (field) firstFields.current.set(person.key, field)
            else firstFields.current.delete(person.key)
          }}
          onChange={(change) => onChange(people.map((old) => (old.key === person.key ? { ...old, ...change } : old)))}
          onRemove={() => remove(people, at)}
        />
      ))}
      {people ? <AddRow ref={addButton} title="Add a person" onClick={() => add(people)} testId="add-person" /> : <SectionState onRetry={onRetry} />}
    </FormSection>
  )
}

interface PersonRowProps {
  person: PersonDraft
  problem?: { field: PersonField; text: string }
  /** Hands over the first field of the row, so that it can get the keyboard. */
  keepField: (field: HTMLInputElement | null) => void
  onChange: (change: Partial<PersonDraft>) => void
  onRemove: () => void
}

/**
 * One person. On a wide window it is one line; on a narrow one the names, the email with the title, and the switch
 * each have their own.
 */
function PersonRow({ person, problem, keepField, onChange, onRemove }: PersonRowProps) {
  const switchId = useId()
  const label = personLabel(person)

  /** Builds the props the text fields of the row share. */
  function field(name: PersonField) {
    return { value: person[name], onChange: (value: string) => onChange({ [name]: value }), problem: problem?.field === name ? problem.text : null, autoComplete: 'off', bare: true }
  }

  return (
    <div
      role="group"
      aria-label={label || 'New person'}
      className="grid grid-cols-6 gap-x-4 py-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)_auto] lg:py-0"
    >
      <TextField ref={keepField} label="First name" kind="name" className="col-span-3 lg:col-span-1" {...field('first_name')} />
      <TextField label="Last name" kind="name" className="col-span-3 lg:col-span-1" {...field('last_name')} />
      <TextField label="Email" kind="email" className="col-span-4 lg:col-span-1" {...field('email')} />
      <TextField label="Title" kind="name" className="col-span-2 lg:col-span-1" {...field('title')} />
      <div className="col-span-6 flex min-h-[52px] items-center gap-3 self-start lg:col-span-1">
        <label htmlFor={switchId} className="t-meta cursor-pointer text-ink2">
          Gets invoices
        </label>
        <Toggle bare id={switchId} label="Gets invoices" checked={person.invoice_to} onChange={(invoice_to) => onChange({ invoice_to })} />
        <span className="ml-auto">
          <RowAction label={label ? `Remove ${label}` : 'Remove this person'} icon={<X size={19} strokeWidth={2.4} aria-hidden="true" />} onClick={onRemove} />
        </span>
      </div>
    </div>
  )
}
