//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState } from 'react'
import { Pill, PillLink, TextButton } from '../../design/buttons'
import { TextField } from '../../design/fields'
import { RuledStack, Slip } from '../../design/groups'
import { PenWord } from '../../design/marks'
import { FormError } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { getSession } from '../../lib/session'
import { forgotPassword } from './api'
import { AuthLayout } from './AuthLayout'

/**
 * Emails a link that sets another password. After the email is sent the screen stays, and says where to look.
 */
export function ForgotPasswordScreen() {
  // Most people who forget a password have signed in on this browser before, so that email is offered.
  const [email, setEmail] = useState(() => getSession().email ?? '')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  /** The address the link went to. */
  const [sentTo, setSentTo] = useState<string | null>(null)

  /** Checks the form, then asks the server for the email. */
  async function submit() {
    if (busy || sentTo) return
    const address = email.trim()
    if (!address) {
      setProblem('Enter your email address.')
      return
    }
    setBusy(true)
    setProblem('')
    try {
      await forgotPassword(address)
      setSentTo(address)
    } catch (error) {
      setProblem(errorMessage(error, 'We could not send the email. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  if (sentTo) {
    return (
      <AuthLayout
        title="Forgot password"
        headline="Check your email."
        back="/login"
        backLabel="Sign in"
        bottom={
          <PillLink to="/login" variant="main" size="big" data-testid="forgot-done">
            Back to sign in
          </PillLink>
        }
      >
        <Slip>
          <div role="status" className="flex flex-col items-start gap-2.5" data-testid="forgot-sent">
            <PenWord tone="green" lands>
              Sent
            </PenWord>
            <p className="t-name text-ink">Please check your email for further instructions.</p>
            <p className="t-body text-ink2">
              The link went to <strong className="font-semibold break-all text-ink">{sentTo}</strong>. Not there? Have a look in your spam folder.
            </p>
            <TextButton onClick={() => setSentTo(null)} data-testid="forgot-again">
              Use another address
            </TextButton>
          </div>
        </Slip>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title="Forgot password"
      headline="It happens."
      back="/login"
      backLabel="Sign in"
      onSubmit={() => void submit()}
      bottom={
        <Pill type="submit" variant="main" size="big" fills busy={busy} data-testid="forgot-submit">
          Email me a link
        </Pill>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="t-body text-ink2">Tell us your email address and we will send you a link to set a new password.</p>
        <RuledStack>
          <TextField label="Email" kind="email" name="email" value={email} onChange={setEmail} placeholder="you@example.com" autoFocus />
        </RuledStack>
        <FormError>{problem}</FormError>
      </div>
    </AuthLayout>
  )
}
