//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getSession, isSignedIn, setAccountId, signedOutByChoice, signIn, signOut, subscribeSession, useSession } from './session'

/** Makes the browser act as if another tab had changed one stored key. */
function changeInAnotherTab(key: string | null, value: string | null) {
  if (key !== null) {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  }
  window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }))
}

/** Makes every use of the browser's storage fail, as it does when the user has blocked it. */
function blockStorage() {
  const refuse = () => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  }
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse)
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(refuse)
}

/** Loads a copy of the session module that has never stored anything, so one test cannot leak into the next. */
async function freshSession() {
  vi.resetModules()
  return import('./session')
}

describe('getSession', () => {
  it('is empty when nobody has signed in', () => {
    expect(getSession()).toEqual({ token: null, userId: null, accountId: null, email: null })
    expect(isSignedIn()).toBe(false)
  })

  it('reads what a sign-in stored', () => {
    signIn({ token: 'tok', userId: 7, email: 'jane@example.com', accountId: 3 })
    expect(getSession()).toEqual({ token: 'tok', userId: 7, accountId: 3, email: 'jane@example.com' })
    expect(isSignedIn()).toBe(true)
  })

  it('reads the keys the sign-up page writes', () => {
    window.localStorage.setItem('access_token', 'from-signup')
    window.localStorage.setItem('user_id', '12')
    window.localStorage.setItem('account_id', '34')
    window.localStorage.setItem('user_email', 'new@example.com')
    changeInAnotherTab(null, null)
    expect(getSession()).toEqual({ token: 'from-signup', userId: 12, accountId: 34, email: 'new@example.com' })
  })

  it('gives back the same object until something changes', () => {
    signIn({ token: 'tok', userId: 7 })
    const first = getSession()
    expect(getSession()).toBe(first)
    setAccountId(5)
    expect(getSession()).not.toBe(first)
    expect(getSession().accountId).toBe(5)
  })

  it.each(['abc', '0', '-4', '1.5', '', '12abc', 'NaN', 'Infinity'])('counts the stored id "%s" as missing', (stored) => {
    window.localStorage.setItem('access_token', 'tok')
    window.localStorage.setItem('user_id', stored)
    window.localStorage.setItem('account_id', stored)
    changeInAnotherTab(null, null)
    expect(getSession().userId).toBeNull()
    expect(getSession().accountId).toBeNull()
    expect(isSignedIn()).toBe(false)
  })

  it('counts an empty token or email as missing', () => {
    window.localStorage.setItem('access_token', '')
    window.localStorage.setItem('user_email', '')
    window.localStorage.setItem('user_id', '7')
    changeInAnotherTab(null, null)
    expect(getSession().token).toBeNull()
    expect(getSession().email).toBeNull()
    expect(isSignedIn()).toBe(false)
  })
})

describe('isSignedIn', () => {
  it('needs both a token and a user', () => {
    expect(isSignedIn({ token: 'tok', userId: 7, accountId: null, email: null })).toBe(true)
    expect(isSignedIn({ token: 'tok', userId: null, accountId: 1, email: 'a@example.com' })).toBe(false)
    expect(isSignedIn({ token: null, userId: 7, accountId: 1, email: 'a@example.com' })).toBe(false)
  })
})

describe('signIn', () => {
  it('stores the sign-in under the keys the other pages use', () => {
    signIn({ token: 'tok', userId: 7, email: 'jane@example.com', accountId: 3 })
    expect(window.localStorage.getItem('access_token')).toBe('tok')
    expect(window.localStorage.getItem('user_id')).toBe('7')
    expect(window.localStorage.getItem('account_id')).toBe('3')
    expect(window.localStorage.getItem('user_email')).toBe('jane@example.com')
  })

  it('leaves the open business and the email alone when none is given', () => {
    signIn({ token: 'old', userId: 7, email: 'jane@example.com', accountId: 3 })
    signIn({ token: 'new', userId: 7 })
    expect(getSession()).toEqual({ token: 'new', userId: 7, accountId: 3, email: 'jane@example.com' })
  })

  it('opens no business when the account is null', () => {
    signIn({ token: 'tok', userId: 7, accountId: null })
    expect(getSession().accountId).toBeNull()
  })
})

describe('setAccountId', () => {
  it('opens another business', () => {
    signIn({ token: 'tok', userId: 7, accountId: 3 })
    setAccountId(9)
    expect(getSession().accountId).toBe(9)
    expect(window.localStorage.getItem('account_id')).toBe('9')
  })

  it('closes the business when given nothing', () => {
    signIn({ token: 'tok', userId: 7, accountId: 3 })
    setAccountId(null)
    expect(getSession().accountId).toBeNull()
    expect(window.localStorage.getItem('account_id')).toBeNull()
  })
})

describe('signOut', () => {
  it('forgets the sign-in and keeps the email for the sign-in form', () => {
    signIn({ token: 'tok', userId: 7, email: 'jane@example.com', accountId: 3 })
    signOut()
    expect(getSession()).toEqual({ token: null, userId: null, accountId: null, email: 'jane@example.com' })
    expect(isSignedIn()).toBe(false)
    expect(window.localStorage.getItem('access_token')).toBeNull()
  })
})

describe('signedOutByChoice', () => {
  it('is true after the person signs out here, until someone signs in', () => {
    signIn({ token: 'tok', userId: 7 })
    expect(signedOutByChoice()).toBe(false)
    signOut()
    expect(signedOutByChoice()).toBe(true)
    signIn({ token: 'tok', userId: 7 })
    expect(signedOutByChoice()).toBe(false)
  })

  it('stays false when the server ended the sign-in', () => {
    signIn({ token: 'tok', userId: 7 })
    signOut({ expired: true })
    expect(signedOutByChoice()).toBe(false)
    expect(isSignedIn()).toBe(false)
  })
})

describe('subscribeSession', () => {
  it('tells its listener about every change in this tab, until it is stopped', () => {
    const listener = vi.fn()
    const stop = subscribeSession(listener)
    signIn({ token: 'tok', userId: 7 })
    setAccountId(2)
    signOut()
    expect(listener).toHaveBeenCalledTimes(3)
    stop()
    signIn({ token: 'tok', userId: 7 })
    expect(listener).toHaveBeenCalledTimes(3)
  })

  it('tells its listener when another tab signs in, switches business or signs out', () => {
    const listener = vi.fn()
    const stop = subscribeSession(listener)

    changeInAnotherTab('access_token', 'other-tab')
    changeInAnotherTab('user_id', '8')
    expect(listener).toHaveBeenCalledTimes(2)
    expect(getSession()).toMatchObject({ token: 'other-tab', userId: 8 })

    changeInAnotherTab('account_id', '4')
    expect(getSession().accountId).toBe(4)

    changeInAnotherTab('access_token', null)
    expect(isSignedIn()).toBe(false)
    expect(listener).toHaveBeenCalledTimes(4)
    stop()
  })

  it('tells its listener when another tab clears the whole storage', () => {
    signIn({ token: 'tok', userId: 7 })
    const listener = vi.fn()
    const stop = subscribeSession(listener)
    window.localStorage.clear()
    changeInAnotherTab(null, null)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(isSignedIn()).toBe(false)
    stop()
  })

  it('ignores a change to a key that is not part of the session', () => {
    const listener = vi.fn()
    const stop = subscribeSession(listener)
    changeInAnotherTab('theme', 'dark')
    expect(listener).not.toHaveBeenCalled()
    stop()
  })

  it('stops listening to other tabs when it is stopped', () => {
    const listener = vi.fn()
    subscribeSession(listener)()
    changeInAnotherTab('access_token', 'other-tab')
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('useSession', () => {
  it('draws again when someone signs in, switches business or signs out', () => {
    const { result } = renderHook(() => useSession())
    expect(result.current.token).toBeNull()

    act(() => signIn({ token: 'tok', userId: 7, accountId: 1 }))
    expect(result.current).toMatchObject({ token: 'tok', userId: 7, accountId: 1 })

    act(() => setAccountId(2))
    expect(result.current.accountId).toBe(2)

    act(() => signOut())
    expect(result.current.token).toBeNull()
  })

  it('follows a sign-out made in another tab', () => {
    signIn({ token: 'tok', userId: 7, accountId: 1 })
    const { result } = renderHook(() => useSession())
    expect(result.current.token).toBe('tok')
    act(() => changeInAnotherTab('access_token', null))
    expect(result.current.token).toBeNull()
  })
})

describe('a browser that blocks storage', () => {
  it('reads as signed out and does not break the app', async () => {
    const session = await freshSession()
    blockStorage()
    expect(session.getSession()).toEqual({ token: null, userId: null, accountId: null, email: null })
    expect(session.isSignedIn()).toBe(false)
  })

  it('keeps a sign-in for as long as the page is open', async () => {
    const session = await freshSession()
    blockStorage()
    expect(() => session.signIn({ token: 'tok', userId: 7, email: 'jane@example.com', accountId: 3 })).not.toThrow()
    expect(session.getSession()).toEqual({ token: 'tok', userId: 7, accountId: 3, email: 'jane@example.com' })
    expect(session.isSignedIn()).toBe(true)

    session.setAccountId(9)
    expect(session.getSession().accountId).toBe(9)
  })

  it('still signs out', async () => {
    const session = await freshSession()
    blockStorage()
    session.signIn({ token: 'tok', userId: 7, email: 'jane@example.com', accountId: 3 })
    expect(() => session.signOut()).not.toThrow()
    expect(session.getSession()).toEqual({ token: null, userId: null, accountId: null, email: 'jane@example.com' })
  })

  it('keeps a sign-in when only writing fails, as when the storage is full', async () => {
    const session = await freshSession()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    })
    session.signIn({ token: 'tok', userId: 7 })
    expect(session.isSignedIn()).toBe(true)
    session.signOut()
    expect(session.isSignedIn()).toBe(false)
  })

  it('goes back to the stored sign-in once storage works again', async () => {
    const session = await freshSession()
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    })
    session.signIn({ token: 'page-only', userId: 7 })
    full.mockRestore()
    session.signIn({ token: 'stored', userId: 8 })
    expect(session.getSession()).toMatchObject({ token: 'stored', userId: 8 })
    expect(window.localStorage.getItem('access_token')).toBe('stored')
  })
})
