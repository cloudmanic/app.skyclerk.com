//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { accountKey, useRefresh } from '../../api/core'
import type { GivenRole } from '../../api/members'
import { inviteUser } from '../../api/users'
import { Pill } from '../../design/buttons'
import { NoteField, TextField } from '../../design/fields'
import { FormSection } from '../../design/groups'
import { useOverlay } from '../../design/overlays'
import { Screen } from '../../design/screen'
import { FormError } from '../../design/states'
import { errorMessage, fieldError } from '../../lib/api'
import { hasProblems, personFieldOf, personProblems, type PersonField, type Problems } from './forms'
import { ManagersOnly, RoleSection } from './parts'

const TITLE = 'Invite someone'

/** The fields of the invite that can be wrong. */
type InviteField = PersonField | 'role'

/**
 * Finds what a refusal is about. The server answers an invite with one sentence and no name of a field. Null means
 * that it belongs under the whole form.
 */
function wrongField(error: unknown, text: string): InviteField | null {
  if (fieldError(error, 'role') || /\brole\b/i.test(text)) return 'role'
  return fieldError(error, 'email') ? 'email' : personFieldOf(text)
}

/**
 * The screen that invites someone to the business, for the owner and admins.
 */
export function InviteUserScreen() {
  return (
    <ManagersOnly title={TITLE} back="/settings/users" width="form">
      <InviteForm />
    </ManagersOnly>
  )
}

/**
 * The form with who is invited and what they may do.
 */
function InviteForm() {
  const overlay = useOverlay()
  const navigate = useNavigate()
  const refresh = useRefresh()
  const client = useQueryClient()
  const [values, setValues] = useState({ firstName: '', lastName: '', email: '' })
  // It starts on the role that gives the least access, so that a slip opens nothing.
  const [role, setRole] = useState<GivenRole>('member')
  const [message, setMessage] = useState('')
  const [problems, setProblems] = useState<Problems<InviteField>>({})
  const [formProblem, setFormProblem] = useState('')
  const [busy, setBusy] = useState(false)

  /** Changes one field and takes its message away, since it is about what was typed before. */
  function change(field: PersonField, value: string) {
    setValues((now) => ({ ...now, [field]: value }))
    setProblems((now) => ({ ...now, [field]: undefined }))
  }

  /** Checks the form, sends the invite, and returns to the list. */
  async function send() {
    if (busy) return
    const found = personProblems(values, 'Email address is not valid.')
    setProblems(found)
    setFormProblem('')
    if (hasProblems(found)) return
    setBusy(true)
    try {
      await inviteUser({ first_name: values.firstName, last_name: values.lastName, email: values.email, role, message })
    } catch (error) {
      const text = errorMessage(error)
      const field = wrongField(error, text)
      if (field) setProblems({ [field]: text })
      else setFormProblem(text)
      setBusy(false)
      return
    }
    // The next screen waits for lists it does not have, but shows old ones at once. With the old ones, somebody who
    // worked alone until now would see the screen for one person once more.
    client.removeQueries({ queryKey: accountKey('users', 'invites') })
    client.removeQueries({ queryKey: accountKey('members', 'list', 'all') })
    void refresh('users')
    void refresh('members')
    overlay.toast(`The invite is on its way to ${values.firstName.trim()}.`)
    void navigate('/settings/users')
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void send()
      }}
    >
      <Screen
        title={TITLE}
        width="form"
        back="/settings/users"
        hero={<p className="t-body mt-2 text-ink2">We email them a link to join. Someone who already uses Skyclerk joins right away.</p>}
        bottom={
          <div className="flex w-full flex-col gap-2.5">
            <FormError>{formProblem}</FormError>
            <Pill type="submit" variant="main" size="big" busy={busy} data-testid="invite-send">
              Send invite
            </Pill>
          </div>
        }
      >
        <FormSection title="Who">
          <TextField label="First name" kind="name" value={values.firstName} onChange={(value) => change('firstName', value)} problem={problems.firstName} />
          <TextField label="Last name" kind="name" value={values.lastName} onChange={(value) => change('lastName', value)} problem={problems.lastName} />
          <TextField label="Email" kind="email" autoComplete="off" value={values.email} onChange={(value) => change('email', value)} problem={problems.email} />
        </FormSection>
        <RoleSection
          title="What they can do"
          value={role}
          problem={problems.role}
          onChange={(next) => {
            setRole(next)
            setProblems((now) => ({ ...now, role: undefined }))
          }}
        />
        <FormSection>
          <NoteField label="Message" value={message} onChange={setMessage} placeholder="A few words, if you like" />
        </FormSection>
      </Screen>
    </form>
  )
}
