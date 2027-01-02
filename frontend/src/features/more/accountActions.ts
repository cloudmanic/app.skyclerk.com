//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { clearAccount, createAccount, deleteAccount, starAccount, updateAccount, type AccountChanges } from '../../api/account'
import { logout, switchAccount, useAccount, useRefresh, useRefreshMe } from '../../api/core'
import type { Account, Me, User } from '../../api/types'
import { useOverlay, type Overlay } from '../../design/overlays'
import { errorMessage } from '../../lib/api'
import { newAccountNameProblem } from './forms'
import { listName } from './parts'

/**
 * Says whether what was typed is the name of the business. Case and the spaces around it do not count,
 * because a phone's keyboard changes both without being asked.
 */
export function isSameName(typed: string, name: string): boolean {
  return typed.trim().toLowerCase() === name.trim().toLowerCase()
}

/**
 * Saves a change to the account and returns the account as the server now holds it.
 */
export function saveAccount(current: Account, changes: AccountChanges): Promise<Account> {
  return updateAccount(current, changes)
}

/**
 * Explains a failed change in a dialog.
 */
export function explain(overlay: Overlay, error: unknown): Promise<void> {
  return overlay.message({ title: 'Oops!', message: errorMessage(error) })
}

/**
 * Returns a function that writes the person's businesses into the loaded copy of the person. A switch
 * of business only works for one that is in that list, and must not wait for another request.
 */
function useSetAccounts(): (change: (accounts: Account[]) => Account[]) => void {
  const client = useQueryClient()
  return (change) => client.setQueriesData<Me>({ queryKey: ['me'] }, (me) => (me ? { ...me, accounts: change(me.accounts) } : me))
}

/**
 * Returns the function that asks for a name, creates another business under the same subscription and opens it.
 */
export function useAddAccount(): () => Promise<void> {
  const overlay = useOverlay()
  const navigate = useNavigate()
  const { accounts } = useAccount()
  const setAccounts = useSetAccounts()
  const refreshMe = useRefreshMe()
  return async () => {
    let created: Account | undefined
    const typed = await overlay.prompt({
      title: 'Add account',
      message: 'For another business, at no extra cost. It opens with empty books.',
      confirm: 'Add',
      fields: [{ label: 'Name', placeholder: 'Account name', kind: 'name' }],
      check: async ([name]) => {
        const problem = newAccountNameProblem(name, accounts)
        if (problem) return problem
        created = await createAccount(name)
        return null
      },
    })
    const account = created
    if (!typed || !account) return
    setAccounts((all) => [...all.filter((item) => item.id !== account.id), account])
    switchAccount(account.id)
    overlay.toast(`${account.name} is open.`)
    void navigate('/more')
    void refreshMe()
  }
}

/**
 * Returns the function that turns the star of a business on or off. The lists change at once and are put
 * back if the server refuses, so a tap never waits for the network.
 */
export function useStarAccount(): (account: Account) => Promise<void> {
  const overlay = useOverlay()
  const setAccounts = useSetAccounts()
  return async (account) => {
    const show = (starred: boolean) => setAccounts((all) => all.map((item) => (item.id === account.id ? { ...item, starred } : item)))
    show(!account.starred)
    try {
      const saved = await starAccount(account.id, !account.starred)
      show(Boolean(saved.starred))
    } catch (error) {
      show(Boolean(account.starred))
      await explain(overlay, error)
    }
  }
}

/**
 * Returns the function that lets the owner pick who owns the business from here on. The owner's own
 * settings close with it, so it asks twice.
 */
export function useHandOver(): (people: User[]) => Promise<void> {
  const overlay = useOverlay()
  const navigate = useNavigate()
  const { account } = useAccount()
  const refresh = useRefresh()
  const refreshMe = useRefreshMe()
  return async (people) => {
    if (!account) return
    const others = people.filter((person) => person.id !== account.owner_id)
    if (others.length === 0) {
      await overlay.message({ title: 'Nobody to hand it to', message: 'Invite the person under People first. Once they have joined, you can make them the owner.' })
      return
    }
    const id = await overlay.pickOne({ title: 'Who is the new owner?', options: others.map((person) => ({ value: person.id, label: listName(person), detail: person.email })) })
    const person = others.find((other) => other.id === id)
    if (!person) return
    const sure = await overlay.confirm({
      title: `Make ${listName(person)} the owner?`,
      message: 'Are you sure you want to change the owner? You will not be able to access account or billing settings after this.',
      confirm: 'Change owner',
      danger: true,
    })
    if (!sure) return
    try {
      await overlay.busy('Changing the owner…', saveAccount(account, { owner_id: person.id }))
    } catch (error) {
      await explain(overlay, error)
      return
    }
    // Two people have another role now, and the list of people says who the owner is.
    await Promise.all([refreshMe(), refresh('members')])
    overlay.toast(`${listName(person)} is the owner of this account.`)
    void navigate('/more')
  }
}

/**
 * Returns the function that deletes everything in the business once its name has been typed. Returns
 * whether it was done.
 */
export function useClearAccount(): () => Promise<boolean> {
  const overlay = useOverlay()
  const { account } = useAccount()
  const refresh = useRefresh()
  return async () => {
    if (!account) return false
    const typed = await overlay.prompt({
      title: `Clear ${account.name}?`,
      message: `This empties the account: every entry, receipt, contact, category and label. You start over with the standard categories. ALL DATA WILL BE LOST FOREVER.\n\nType the name of the account to go on.`,
      confirm: 'Clear it',
      danger: true,
      fields: [{ label: 'Name', placeholder: account.name }],
      check: async ([name]) => {
        if (!isSameName(name, account.name)) return `Type “${account.name}” to go on.`
        await clearAccount()
        return null
      },
    })
    if (!typed) return false
    await refresh()
    overlay.toast('The account is empty.')
    return true
  }
}

/**
 * Returns the function that deletes the business once its name has been typed, then opens another one
 * or signs out. `paymentNote` says what closing means for the subscription, when something is being paid.
 */
export function useCloseAccount(): (paymentNote?: string | null) => Promise<void> {
  const overlay = useOverlay()
  const navigate = useNavigate()
  const client = useQueryClient()
  const { account } = useAccount()
  const setAccounts = useSetAccounts()
  const refreshMe = useRefreshMe()
  return async (paymentNote) => {
    if (!account) return
    const name = account.name
    let left: Account[] = []
    const typed = await overlay.prompt({
      title: `Close ${name}?`,
      message: [`This deletes ${name} with everything in it, for everyone who uses it. ALL DATA WILL BE LOST FOREVER.`, paymentNote, 'Type the name of the account to go on.'].filter(Boolean).join('\n\n'),
      confirm: 'Close it',
      danger: true,
      fields: [{ label: 'Name', placeholder: name }],
      check: async ([text]) => {
        if (!isSameName(text, name)) return `Type “${name}” to go on.`
        left = await deleteAccount()
        return null
      },
    })
    if (!typed) return
    if (left.length === 0) {
      // The server deleted this sign-in together with the person's last business.
      logout(client)
      void navigate('/login', { replace: true })
    } else {
      setAccounts(() => left)
      switchAccount(left[0].id)
      void navigate('/more', { replace: true })
      void refreshMe()
    }
    await overlay.message({ title: 'Account closed', message: `${name} and everything in it has been deleted.` })
  }
}
