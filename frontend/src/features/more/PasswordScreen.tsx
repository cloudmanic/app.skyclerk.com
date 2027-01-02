//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState } from 'react'
import { useNavigate } from 'react-router'
import { changePassword } from '../../api/me'
import { Pill } from '../../design/buttons'
import { TextField } from '../../design/fields'
import { FormSection } from '../../design/groups'
import { useOverlay } from '../../design/overlays'
import { Screen } from '../../design/screen'
import { FormError } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { hasProblems, PASSWORD_MIN, passwordFieldOf, passwordProblems, type PasswordField, type Problems } from './forms'

/**
 * Changes the signed-in person's password.
 */
export function PasswordScreen() {
  const overlay = useOverlay()
  const navigate = useNavigate()
  const [values, setValues] = useState({ current: '', next: '', confirm: '' })
  const [problems, setProblems] = useState<Problems<PasswordField>>({})
  const [formProblem, setFormProblem] = useState('')
  const [busy, setBusy] = useState(false)

  /** Changes one field and takes its message away, since it is about what was typed before. */
  function change(field: PasswordField, value: string) {
    setValues((now) => ({ ...now, [field]: value }))
    setProblems((now) => ({ ...now, [field]: undefined }))
  }

  /** Checks the form, changes the password, and goes back. */
  async function save() {
    if (busy) return
    const found = passwordProblems(values)
    setProblems(found)
    setFormProblem('')
    if (hasProblems(found)) return
    setBusy(true)
    try {
      await changePassword({ current: values.current, password: values.next, confirm: values.confirm })
    } catch (error) {
      const message = errorMessage(error)
      const field = passwordFieldOf(message)
      if (field) setProblems({ [field]: message })
      else setFormProblem(message)
      setBusy(false)
      return
    }
    overlay.toast('Your password was successfully updated.')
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
        title="Password"
        width="form"
        back="/more"
        bottom={
          <Pill type="submit" variant="main" size="big" busy={busy} data-testid="password-save">
            Change password
          </Pill>
        }
      >
        {/* The labels are short so they fit beside the fields on a phone; each field carries its full name for a screen reader. */}
        <FormSection hint={`At least ${PASSWORD_MIN} characters. You stay signed in on this device.`}>
          <TextField label="Current" aria-label="Current password" kind="password" value={values.current} onChange={(value) => change('current', value)} problem={problems.current} />
          <TextField label="New" aria-label="New password" kind="new-password" value={values.next} onChange={(value) => change('next', value)} problem={problems.next} />
          <TextField label="New again" aria-label="New password again" kind="new-password" value={values.confirm} onChange={(value) => change('confirm', value)} problem={problems.confirm} />
        </FormSection>
        <FormError>{formProblem}</FormError>
      </Screen>
    </form>
  )
}
