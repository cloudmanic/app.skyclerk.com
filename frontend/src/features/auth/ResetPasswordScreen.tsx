//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Pill, PillLink, TextLink } from '../../design/buttons'
import { TextField } from '../../design/fields'
import { RuledStack, Slip } from '../../design/groups'
import { PenWord } from '../../design/marks'
import { useOverlay } from '../../design/overlays'
import { FormError } from '../../design/states'
import { ApiError, errorMessage } from '../../lib/api'
import { isSignedIn } from '../../lib/session'
import { resetPassword } from './api'
import { AuthLayout } from './AuthLayout'
import { MIN_PASSWORD_LENGTH, passwordProblems } from './passwords'

/** What the sign-in screen shows after a reset. */
const DONE_NOTE = 'Your password was successfully reset.'

/**
 * Sets another password with the one-time code from the emailed link, then sends the person to sign in.
 */
export function ResetPasswordScreen() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const overlay = useOverlay()
  const hash = (params.get('hash') ?? '').trim()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  // Fields are marked only after the first try, so nobody is told off for a form they have not filled in yet.
  const [tried, setTried] = useState(false)
  const [problem, setProblem] = useState('')
  /** True once the server has refused the link's code, which is when a fresh email is the way on. */
  const [refused, setRefused] = useState(false)
  const problems = passwordProblems(password, confirm)

  /** Checks the form, then asks the server to change the password. */
  async function submit() {
    if (busy) return
    setTried(true)
    if (problems.password || problems.confirm) return
    setBusy(true)
    setProblem('')
    try {
      await resetPassword(hash, password)
      // Someone who is signed in is moved straight past the sign-in screen and its note, so they are told here.
      if (isSignedIn()) overlay.toast(DONE_NOTE)
      void navigate(`/login?success=${encodeURIComponent(DONE_NOTE)}`, { replace: true })
    } catch (error) {
      setProblem(errorMessage(error, 'We could not reset your password. Please try again.'))
      // A code can be used once and the server gives the same answer for a used, a wrong and a cut-off one.
      setRefused(error instanceof ApiError && error.status === 400)
      setBusy(false)
    }
  }

  // Without the code the server can only refuse, so the form is not offered at all.
  if (!hash) {
    return (
      <AuthLayout
        title="Reset password"
        headline="This link is not complete."
        back="/login"
        backLabel="Sign in"
        bottom={
          <PillLink to="/forgot-password" variant="main" size="big" data-testid="reset-new-link">
            Email me a new link
          </PillLink>
        }
      >
        <Slip>
          <div role="alert" className="flex flex-col items-start gap-2.5" data-testid="reset-no-hash">
            <PenWord tone="red">No code</PenWord>
            <p className="t-name text-ink">We could not read the reset code in this link.</p>
            <p className="t-body text-ink2">
              Open the link from the email again, and make sure all of it was copied. Or ask for a new email, it only takes a moment.
            </p>
          </div>
        </Slip>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title="Reset password"
      headline="Choose a new password."
      back="/login"
      backLabel="Sign in"
      onSubmit={() => void submit()}
      bottom={
        <Pill type="submit" variant="main" size="big" fills busy={busy} data-testid="reset-submit">
          Reset password
        </Pill>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="t-body text-ink2">Please enter a new password below. It needs at least {MIN_PASSWORD_LENGTH} characters.</p>
        <RuledStack>
          <TextField
            label="Password"
            kind="new-password"
            name="password"
            value={password}
            onChange={setPassword}
            problem={tried ? problems.password : null}
            autoFocus
          />
          <TextField
            label="Confirm"
            aria-label="Confirm password"
            kind="new-password"
            name="password_confirm"
            value={confirm}
            onChange={setConfirm}
            problem={tried ? problems.confirm : null}
          />
        </RuledStack>
        <FormError>{problem}</FormError>
        {refused && (
          <div className="flex flex-col items-start" data-testid="reset-refused">
            <p className="t-body text-ink2">A reset link works once. If this one has been used or is old, ask for a new email.</p>
            <TextLink to="/forgot-password" arrow data-testid="reset-new-link">
              Email me a new link
            </TextLink>
          </div>
        )}
      </div>
    </AuthLayout>
  )
}
