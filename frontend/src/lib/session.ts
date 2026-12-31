//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useSyncExternalStore } from 'react'

/** Who is signed in on this browser, and which business they have open. */
export interface Session {
  token: string | null
  userId: number | null
  accountId: number | null
  /** The email typed at sign-in, kept after sign-out so the sign-in form can offer it again. */
  email: string | null
}

// The sign-up page and older versions of the app write these same keys, so they must not be renamed.
const KEYS = { token: 'access_token', userId: 'user_id', accountId: 'account_id', email: 'user_email' } as const

const listeners = new Set<() => void>()
let snapshot: Session | null = null

/** What the browser refused to store. It is kept here so a sign-in still lasts as long as the page. */
const unsaved = new Map<string, string>()

/**
 * Reads one key from the browser's storage. Storage can be turned off (private mode, blocked cookies), and
 * the app must still load then, so a failure reads as "nothing stored".
 */
function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key) ?? unsaved.get(key) ?? null
  } catch {
    return unsaved.get(key) ?? null
  }
}

/**
 * Writes or removes one key. A failure is ignored for the same reason `read` ignores one.
 */
function write(key: string, value: string | null) {
  unsaved.delete(key)
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch {
    // The session then lasts only as long as the page.
    if (value !== null) unsaved.set(key, value)
  }
}

/**
 * Reads a stored id. Anything that is not a whole number above zero counts as missing.
 */
function readId(key: string): number | null {
  const value = Number(read(key))
  return Number.isInteger(value) && value > 0 ? value : null
}

/**
 * Tells every subscriber that the session changed.
 */
function emit() {
  snapshot = null
  listeners.forEach((listener) => listener())
}

/**
 * Returns the session as it is stored now. The same object is returned until something changes,
 * which is what `useSyncExternalStore` needs.
 */
export function getSession(): Session {
  snapshot ??= { token: read(KEYS.token) || null, userId: readId(KEYS.userId), accountId: readId(KEYS.accountId), email: read(KEYS.email) || null }
  return snapshot
}

/**
 * Says whether someone is signed in.
 */
export function isSignedIn(session: Session = getSession()): boolean {
  return Boolean(session.token && session.userId)
}

/** True from the moment the person chooses to sign out until the next sign-in or page load. */
let leftByChoice = false

/**
 * Whether the person chose to sign out since this page loaded. The sign-in page then opens plain, so
 * the next person to sign in does not land on the screen the last one had open.
 */
export function signedOutByChoice(): boolean {
  return leftByChoice
}

/**
 * Stores a new sign-in.
 */
export function signIn(values: { token: string; userId: number; email?: string; accountId?: number | null }) {
  leftByChoice = false
  write(KEYS.token, values.token)
  write(KEYS.userId, String(values.userId))
  if (values.email) write(KEYS.email, values.email)
  if (values.accountId) write(KEYS.accountId, String(values.accountId))
  emit()
}

/**
 * Opens another business. Everything on screen that belongs to a business reloads, because its data is
 * cached under the business's id.
 */
export function setAccountId(accountId: number | null) {
  write(KEYS.accountId, accountId ? String(accountId) : null)
  emit()
}

/**
 * Forgets the sign-in. The email stays, so the sign-in form can offer it next time. `expired` says the
 * server ended the sign-in, not the person, so they may return to the screen they were on.
 */
export function signOut(options: { expired?: boolean } = {}) {
  leftByChoice = !options.expired
  write(KEYS.token, null)
  write(KEYS.userId, null)
  write(KEYS.accountId, null)
  emit()
}

/**
 * Runs a function on every change to the session, in this tab or another one. Returns the function that stops it.
 */
export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener)
  /** Another tab signed in, signed out or switched business. */
  function onStorage(event: StorageEvent) {
    if (event.key === null || (Object.values(KEYS) as string[]).includes(event.key)) emit()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

/**
 * The session, kept current. A component that uses it draws again when someone signs in, signs out or switches business.
 */
export function useSession(): Session {
  return useSyncExternalStore(subscribeSession, getSession)
}
