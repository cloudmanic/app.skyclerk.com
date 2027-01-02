//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useId, useRef, useState, type FormEvent } from 'react'
import { createContact } from '../../api/contacts'
import type { Contact } from '../../api/types'
import { Pill } from '../../design/buttons'
import { TextField } from '../../design/fields'
import { RuledStack } from '../../design/groups'
import { Screen } from '../../design/screen'
import { FormError } from '../../design/states'
import { ApiError, errorMessage, fieldError } from '../../lib/api'
import { contactProblem, type ContactDraft } from './draft'

/** The fields of the form the server can refuse by name. */
const KNOWN_FIELDS = ['name', 'first_name', 'last_name', 'email']

interface NewContactFormProps {
  /** What was typed in the contact search, used as the company name to start with. */
  startName: string
  /** Runs with the stored contact once it is added. */
  onAdded: (contact: Contact) => void
}

/**
 * The short form that adds a contact without leaving the entry: a company, or a person's first and last
 * name, and an email if there is one. It is a step of the editor's own sheet.
 */
export function NewContactForm({ startName, onAdded }: NewContactFormProps) {
  const [contact, setContact] = useState<ContactDraft>({ name: startName, first_name: '', last_name: '', email: '' })
  const [error, setError] = useState<unknown>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const sending = useRef(false)
  const formId = useId()

  /** Changes one field of the form. */
  function set(field: keyof ContactDraft, value: string) {
    setContact((now) => ({ ...now, [field]: value }))
  }

  /** Checks the form, adds the contact and hands it to the entry. */
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending.current) return
    const missing = contactProblem(contact)
    setProblem(missing)
    setError(null)
    if (missing) return
    sending.current = true
    setSaving(true)
    try {
      onAdded(await createContact(contact))
    } catch (failure) {
      setError(failure)
      sending.current = false
      setSaving(false)
    }
  }

  // A refusal that names no field of this form is shown on its own, under the fields.
  const hasFieldError = error instanceof ApiError && KNOWN_FIELDS.some((field) => error.fields[field])
  const loose = problem ?? (error && !hasFieldError ? errorMessage(error) : null)

  return (
    <Screen
      title="New contact"
      headline="Who is it?"
      trailing="New contact"
      bottom={
        <Pill type="submit" form={formId} variant="main" size="big" busy={saving} data-testid="contact-save">
          Add contact
        </Pill>
      }
    >
      <form id={formId} onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-3.5">
        <RuledStack>
          <TextField label="Company" kind="name" value={contact.name} onChange={(value) => set('name', value)} problem={fieldError(error, 'name')} autoFocus maxLength={255} />
          <TextField label="First name" kind="name" value={contact.first_name} onChange={(value) => set('first_name', value)} problem={fieldError(error, 'first_name')} maxLength={255} />
          <TextField label="Last name" kind="name" value={contact.last_name} onChange={(value) => set('last_name', value)} problem={fieldError(error, 'last_name')} maxLength={255} />
          <TextField label="Email" kind="email" value={contact.email} onChange={(value) => set('email', value)} problem={fieldError(error, 'email')} placeholder="Optional" maxLength={255} />
        </RuledStack>
        {/* Enter in a field presses the first submit button inside the form, and the visible one stands outside it, at the foot of the sheet. */}
        <button type="submit" hidden tabIndex={-1} />
        <FormError>{loose}</FormError>
        <p className="t-meta text-ink2">A company name is enough, or a first and a last name. Address, phone and the rest can be added later under More, then Clients &amp; contacts.</p>
      </form>
    </Screen>
  )
}
