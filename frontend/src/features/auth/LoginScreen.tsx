//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { Pill, TextLink } from '../../design/buttons'
import { TextField } from '../../design/fields'
import { RuledStack } from '../../design/groups'
import { FormError, FormNote } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { config } from '../../lib/config'
import { getSession } from '../../lib/session'
import { login } from './api'
import { AuthLayout } from './AuthLayout'

/**
 * The sign-in screen. A good sign-in is stored, and the guard around this screen then moves the person
 * into the app, to the page they first asked for when there was one.
 */
export function LoginScreen() {
  const [params] = useSearchParams()
  // A sandbox build lets a link fill in the form, so a reviewer signs in to a sample account with one press.
  const linked = config.previewLogin
  // The email of the last sign-in on this browser is offered again, so most people only type a password.
  const [email, setEmail] = useState(() => (linked && params.get('email')) || (getSession().email ?? ''))
  const [password, setPassword] = useState(() => (linked && params.get('password')) || '')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  /** Checks the form, then asks the server to sign in. */
  async function submit() {
    if (busy) return
    if (!email.trim() || !password) {
      setProblem('Enter your email address and your password.')
      return
    }
    setBusy(true)
    setProblem('')
    try {
      await login(email, password)
    } catch (error) {
      setProblem(errorMessage(error, 'We could not sign you in. Please try again.'))
      setBusy(false)
    }
  }

  return (
    <AuthLayout
      title="Sign in"
      headline="Welcome back."
      onSubmit={() => void submit()}
      bottom={
        <Pill type="submit" variant="main" size="big" fills busy={busy} data-testid="login-submit">
          Sign in
        </Pill>
      }
    >
      <div className="flex flex-col gap-4">
        {/* Shown after a password reset sends the person here. */}
        <FormNote>{params.get('success')}</FormNote>
        <RuledStack>
          <TextField label="Email" kind="email" name="email" value={email} onChange={setEmail} placeholder="you@example.com" autoFocus={!email} />
          <TextField label="Password" kind="password" name="password" value={password} onChange={setPassword} autoFocus={Boolean(email)} />
        </RuledStack>
        <FormError>{problem}</FormError>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <TextLink to="/forgot-password" data-testid="login-forgot">
            Forgot password?
          </TextLink>
          <TextLink to="/register" data-testid="login-register">
            Create a free account
          </TextLink>
        </div>
      </div>
    </AuthLayout>
  )
}
