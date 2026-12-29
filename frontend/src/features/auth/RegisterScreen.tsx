//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState } from 'react'
import { Navigate, useLocation } from 'react-router'
import { isSignedIn, useSession } from '../../lib/session'
import { readInvite } from './invite'
import { RegisterForm } from './RegisterForm'

/**
 * The sign-up screen, opened by hand or from an invite email. Someone who is signed in has no use for a
 * second account and goes to the app, unless the address carries an invite: that may be for another person
 * using the same browser, so the form is still offered.
 */
export function RegisterScreen() {
  const session = useSession()
  const { search } = useLocation()
  // The address fills the form once. What is typed afterwards must not be replaced by it.
  const [invite] = useState(() => readInvite(search))
  if (isSignedIn(session) && !invite.token) return <Navigate to="/" replace />
  return <RegisterForm invite={invite} />
}
