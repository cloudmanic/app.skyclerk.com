//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useAccount, useRefresh } from '../../api/core'
import { inviteUser } from '../../api/users'
import { Pill } from '../../design/buttons'
import { NoteField, TextField } from '../../design/fields'
import { FormSection } from '../../design/groups'
import { useOverlay } from '../../design/overlays'
import { Screen } from '../../design/screen'
import { FormError } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { hasProblems, personFieldOf, personProblems, type PersonField, type Problems } from './forms'
import { LooseText } from './parts'

/**
 * The form that invites someone to the account.
 */
export function InviteUserScreen() {
  const { account } = useAccount()
  const overlay = useOverlay()
  const navigate = useNavigate()
  const refresh = useRefresh()
  const [values, setValues] = useState({ firstName: '', lastName: '', email: '' })
  const [message, setMessage] = useState('')
  const [problems, setProblems] = useState<Problems<PersonField>>({})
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
      await inviteUser({ first_name: values.firstName, last_name: values.lastName, email: values.email, message })
    } catch (error) {
      const text = errorMessage(error)
      const field = personFieldOf(text)
      if (field) setProblems({ [field]: text })
      else setFormProblem(text)
      setBusy(false)
      return
    }
    await refresh('users')
    overlay.toast('User successfully invited!')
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
        title="Invite someone"
        width="form"
        back="/settings/users"
        bottom={
          <Pill type="submit" variant="main" size="big" busy={busy} data-testid="invite-send">
            Send invite
          </Pill>
        }
      >
        <LooseText>
          We send them an email with a link to join. They can see and change every entry of {account?.name ?? 'this account'}. Someone who already uses Skyclerk joins right away.
        </LooseText>
        <FormSection>
          <TextField label="First name" kind="name" value={values.firstName} onChange={(value) => change('firstName', value)} problem={problems.firstName} />
          <TextField label="Last name" kind="name" value={values.lastName} onChange={(value) => change('lastName', value)} problem={problems.lastName} />
          <TextField label="Email" kind="email" autoComplete="off" value={values.email} onChange={(value) => change('email', value)} problem={problems.email} />
          <NoteField label="Message" value={message} onChange={setMessage} placeholder="A few words, if you like" />
        </FormSection>
        <FormError>{formProblem}</FormError>
      </Screen>
    </form>
  )
}
