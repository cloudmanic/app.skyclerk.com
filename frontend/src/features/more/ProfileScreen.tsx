//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useAccount, useRefreshMe } from '../../api/core'
import { updateProfile } from '../../api/me'
import type { Me } from '../../api/types'
import { Pill } from '../../design/buttons'
import { TextField } from '../../design/fields'
import { FormSection } from '../../design/groups'
import { useOverlay } from '../../design/overlays'
import { Screen } from '../../design/screen'
import { FormError, LoadingState } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { fullName } from '../../lib/text'
import { hasProblems, personFieldOf, personProblems, type PersonField, type Problems } from './forms'
import { HeroPerson } from './parts'

/**
 * The signed-in person's name and email.
 */
export function ProfileScreen() {
  const { me } = useAccount()
  if (!me) {
    return (
      <Screen title="Profile" width="form" back="/more">
        <LoadingState text="Loading your profile…" />
      </Screen>
    )
  }
  return <ProfileForm me={me} />
}

/**
 * The form itself. It starts with what is saved, so it is only drawn once the person has loaded.
 */
function ProfileForm({ me }: { me: Me }) {
  const overlay = useOverlay()
  const navigate = useNavigate()
  const refreshMe = useRefreshMe()
  const [values, setValues] = useState({ firstName: me.first_name, lastName: me.last_name, email: me.email })
  const [problems, setProblems] = useState<Problems<PersonField>>({})
  const [formProblem, setFormProblem] = useState('')
  const [busy, setBusy] = useState(false)

  /** Changes one field and takes its message away, since it is about what was typed before. */
  function change(field: PersonField, value: string) {
    setValues((now) => ({ ...now, [field]: value }))
    setProblems((now) => ({ ...now, [field]: undefined }))
  }

  /** Checks the form, saves it, and goes back. */
  async function save() {
    if (busy) return
    const found = personProblems(values)
    setProblems(found)
    setFormProblem('')
    if (hasProblems(found)) return
    setBusy(true)
    try {
      await updateProfile({ first_name: values.firstName, last_name: values.lastName, email: values.email })
    } catch (error) {
      const message = errorMessage(error)
      const field = personFieldOf(message)
      if (field) setProblems({ [field]: message })
      else setFormProblem(message)
      setBusy(false)
      return
    }
    await refreshMe()
    overlay.toast('Your profile has been updated.')
    void navigate('/more')
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <Screen
        title="Profile"
        width="form"
        back="/more"
        hero={<HeroPerson name={fullName(values.firstName, values.lastName) || values.email} detail={values.email} />}
        bottom={
          <Pill type="submit" variant="main" size="big" busy={busy} data-testid="profile-save">
            Save profile
          </Pill>
        }
      >
        <FormSection hint="You sign in with this email address.">
          <TextField label="First name" kind="name" autoComplete="given-name" value={values.firstName} onChange={(value) => change('firstName', value)} problem={problems.firstName} />
          <TextField label="Last name" kind="name" autoComplete="family-name" value={values.lastName} onChange={(value) => change('lastName', value)} problem={problems.lastName} />
          <TextField label="Email" kind="email" value={values.email} onChange={(value) => change('email', value)} problem={problems.email} />
        </FormSection>
        <FormError>{formProblem}</FormError>
      </Screen>
    </form>
  )
}
