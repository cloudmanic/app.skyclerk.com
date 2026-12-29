//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { logout } from '../../api/core'
import { Pill, TextLink } from '../../design/buttons'
import { TextField } from '../../design/fields'
import { RuledStack, SectionLabel, Slip } from '../../design/groups'
import { FormError } from '../../design/states'
import { track } from '../../lib/analytics'
import { ApiError, errorMessage } from '../../lib/api'
import { config } from '../../lib/config'
import { getSession, isSignedIn, signIn } from '../../lib/session'
import { register } from './api'
import { AuthLayout } from './AuthLayout'
import type { Invite } from './invite'
import { MIN_PASSWORD_LENGTH } from './passwords'
import { defaultCompany, firstProblem, MAX_COMPANY_LENGTH, registerProblems, type CheckedField, type RegisterFields } from './registerFields'
import { TurnstileBox } from './TurnstileBox'
import { useTurnstile } from './useTurnstile'
import { WhySkyclerk } from './WhySkyclerk'

/** Shown when the server broke or could not be reached, where it has no words of its own. */
const SERVER_PROBLEM = `An issue with our server happened. Please try again. If you have further issues please contact ${config.supportEmail}.`

/** Shown when the form is sent before the security check has passed. */
const CHECK_PROBLEM = 'Please complete the security check before signing up.'

/** The pages a person agrees to by signing up. */
const LEGAL_LINKS = [
  { label: 'Terms of Service', href: 'https://skyclerk.com/terms-of-service' },
  { label: 'Privacy', href: 'https://skyclerk.com/privacy-policy' },
  { label: 'Refund', href: 'https://skyclerk.com/refunds' },
]

interface RegisterFormProps {
  /** What the address carried: the fields to fill in, and the invite's code when the person was invited. */
  invite: Invite
}

/**
 * The sign-up form. It makes a person with a first business, or adds an invited person to the business
 * that invited them. A good sign-up is also a sign-in, so the person lands in the app.
 */
export function RegisterForm({ invite }: RegisterFormProps) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const check = useTurnstile('register')
  const isInvite = Boolean(invite.token)
  // Whoever is signed in on this browser when an invite is opened. Read once: this form itself signs someone in.
  const [signedInAs] = useState(() => (isSignedIn() ? (getSession().email ?? 'someone else') : null))
  const [fields, setFields] = useState<RegisterFields>({ first: invite.first, last: invite.last, email: invite.email, password: '', confirm: '', company: '' })
  const [busy, setBusy] = useState(false)
  // Fields are marked only after the first try, so nobody is told off for a form they have not filled in yet.
  const [tried, setTried] = useState(false)
  const [problem, setProblem] = useState('')
  const problemLine = useRef<HTMLDivElement>(null)
  const problems = tried ? registerProblems(fields) : {}

  // The button stays in view at the foot of a long form, so its error is brought into view too.
  useEffect(() => {
    if (problem) problemLine.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [problem])

  /** Changes one field. */
  function set(field: keyof RegisterFields, value: string) {
    setFields((was) => ({ ...was, [field]: value }))
  }

  /** Checks the form, then registers and signs in. */
  async function submit() {
    if (busy) return
    setTried(true)
    const wrong = firstProblem(registerProblems(fields))
    if (wrong) {
      setProblem('')
      document.getElementById(fieldId(wrong))?.focus()
      return
    }
    if (!check.token) {
      setProblem(check.problem ?? CHECK_PROBLEM)
      return
    }
    setBusy(true)
    setProblem('')
    // The email is trimmed the way sign-in trims it, because the server matches it exactly.
    const email = fields.email.trim()
    try {
      const answer = await register({
        first: fields.first.trim(),
        last: fields.last.trim(),
        email,
        password: fields.password,
        company: isInvite ? '' : fields.company.trim(),
        inviteToken: invite.token,
        turnstileToken: check.token,
      })
      // Nothing loaded for the person who was signed in before may be shown to the new one.
      if (isSignedIn()) logout(client)
      signIn({ token: answer.access_token, userId: answer.user_id, email, accountId: answer.account_id })
      track('register', { accountId: answer.account_id })
      void navigate('/', { replace: true })
    } catch (error) {
      // The server has seen the token, and it cannot be sent twice.
      check.reset()
      setProblem(error instanceof ApiError && error.status >= 500 ? SERVER_PROBLEM : errorMessage(error, SERVER_PROBLEM))
      setBusy(false)
    }
  }

  return (
    <AuthLayout
      title="Create your account"
      headline="Let’s set up your books."
      back="/login"
      backLabel="Sign in"
      hero={<WhySkyclerk className="mt-9 hidden md:flex" />}
      onSubmit={() => void submit()}
      bottom={
        <Pill type="submit" variant="main" size="big" fills busy={busy} data-testid="register-submit">
          Create account
        </Pill>
      }
    >
      <p className="t-body text-ink2" data-testid="register-intro">
        {isInvite ? 'You were invited to a business on Skyclerk. Create your sign-in to open its books.' : 'Free for 15 days. No card needed.'}
      </p>
      {signedInAs && (
        <Slip label="Heads up">
          <p className="t-body text-ink" data-testid="register-signed-in">
            This browser is signed in as <strong className="font-semibold break-all">{signedInAs}</strong>. Creating this account signs that person out here.
          </p>
          <TextLink to="/" arrow>
            Back to the app
          </TextLink>
        </Slip>
      )}
      <section>
        <SectionLabel>About you</SectionLabel>
        <RuledStack className="mt-1">
          <TextField id={fieldId('first')} label="First name" kind="name" name="first_name" autoComplete="given-name" value={fields.first} onChange={(value) => set('first', value)} problem={problems.first} autoFocus={!fields.first} />
          <TextField id={fieldId('last')} label="Last name" kind="name" name="last_name" autoComplete="family-name" value={fields.last} onChange={(value) => set('last', value)} problem={problems.last} />
          <TextField id={fieldId('email')} label="Email" kind="email" name="email" value={fields.email} onChange={(value) => set('email', value)} problem={problems.email} hint="Your email is your username." placeholder="you@example.com" />
          <TextField
            id={fieldId('password')}
            label="Password"
            kind="new-password"
            name="password"
            value={fields.password}
            onChange={(value) => set('password', value)}
            problem={problems.password}
            hint={`${MIN_PASSWORD_LENGTH} characters or more. At least one number is best.`}
            autoFocus={Boolean(fields.first)}
          />
          <TextField id={fieldId('confirm')} label="Again" aria-label="Enter your password again" kind="new-password" name="password_repeat" value={fields.confirm} onChange={(value) => set('confirm', value)} problem={problems.confirm} />
        </RuledStack>
      </section>
      {!isInvite && (
        <section>
          <SectionLabel>Your business</SectionLabel>
          <RuledStack className="mt-1">
            <TextField
              label="Company"
              aria-label="Company name"
              kind="name"
              name="company_name"
              autoComplete="organization"
              maxLength={MAX_COMPANY_LENGTH}
              value={fields.company}
              onChange={(value) => set('company', value)}
              placeholder={defaultCompany(fields.first)}
              hint="Optional. Or non-profit, organization, group, school, etc."
            />
          </RuledStack>
        </section>
      )}
      <TurnstileBox check={check} />
      <div ref={problemLine}>
        <FormError>{problem}</FormError>
      </div>
      <footer className="flex flex-col">
        <p className="t-small text-ink2">By creating an account you agree to the Terms of Service, Privacy and Refund policies.</p>
        <p className="flex flex-wrap gap-x-[18px]">
          {LEGAL_LINKS.map((link) => (
            <a key={link.href} href={link.href} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-[14px] font-semibold text-pen hover:opacity-70 active:opacity-60">
              {link.label}
            </a>
          ))}
        </p>
        <p className="t-small flex flex-wrap items-center gap-x-1.5 text-ink2">
          Have an account?
          <TextLink to="/login" data-testid="register-login">
            Sign in
          </TextLink>
        </p>
      </footer>
      <WhySkyclerk className="flex md:hidden" />
    </AuthLayout>
  )
}

/**
 * Returns the id of a field's input, so the form can put the keyboard in the first field that needs fixing.
 */
function fieldId(field: CheckedField): string {
  return `register-${field}`
}
