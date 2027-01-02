//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { track } from '../lib/analytics'
import { api, ApiError } from '../lib/api'
import { decodeEntities } from '../lib/text'
import { accountKey, useAccount } from './core'
import { orEmpty } from './normalize'
import { useAccountQuery, type ReadOptions } from './query'

/** What a person may do in a business. The owner and admins manage it. A member tracks time. */
export type Role = 'owner' | 'admin' | 'member'

/** The roles that can be given to somebody. A business gets another owner only when it is handed over. */
export type GivenRole = Exclude<Role, 'owner'>

/** Which people of the business to list. */
export type MemberStatus = 'active' | 'archived' | 'all'

/** A person in the business. */
export interface Member {
  id: number
  user_id: number
  /** The first and last name, or the email of someone without a name. */
  name: string
  first_name: string
  last_name: string
  email: string
  role: Role
  /** What a client pays for an hour. 0 is not set. Null is a rate that the signed-in person may not see. */
  default_rate_cents: number | null
  /** What the business pays for an hour, in the same way. */
  cost_rate_cents: number | null
  /** When the person left the business, or null for someone who is in it. */
  archived_at: string | null
  /** True for the signed-in person. */
  is_me: boolean
  created_at: string
  updated_at: string
}

/** What can change about a person. Anything left out stays as the server has it. */
export interface MemberChanges {
  role?: GivenRole
  default_rate_cents?: number
  cost_rate_cents?: number
  archived?: boolean
}

/** The role of the signed-in person in the open business. */
export interface MyRole {
  /** Null until it is known, and when it could not be loaded. */
  role: Role | null
  /** True for the owner and for admins. False until it is known. */
  canManage: boolean
  isLoading: boolean
}

/**
 * Shows a person's name as they typed it, as `fetchMe` does for the signed-in person.
 */
function cleanMember(raw: Member): Member {
  return { ...raw, name: decodeEntities(raw.name), first_name: decodeEntities(raw.first_name), last_name: decodeEntities(raw.last_name) }
}

/**
 * Gets the people of the business. It asks for the most that one page can hold, so nobody is left out.
 */
export async function listMembers(status: MemberStatus = 'active'): Promise<Member[]> {
  return orEmpty(await api.get<Member[] | null>('/members', { query: { status, limit: 500 } })).map(cleanMember)
}

/**
 * Sends a change to a person and returns them as stored. The server wants every field each time, and the list on
 * screen can be old. So the rest is read from the server first, and a new rate never brings an old role back.
 */
async function changeMember(id: number, changes: MemberChanges): Promise<Member> {
  const now = (await listMembers('all')).find((member) => member.id === id)
  if (!now) throw new ApiError(404, 'We could not find this person any more.')
  const { role, default_rate_cents, cost_rate_cents } = now
  return cleanMember(await api.put<Member>(`/members/${id}`, { role, default_rate_cents, cost_rate_cents, archived: now.archived_at !== null, ...changes }))
}

/**
 * Saves the role or the rates of a person. `id` is the member's own id, not their `user_id`.
 */
export async function saveMember(id: number, changes: Omit<MemberChanges, 'archived'>): Promise<Member> {
  const saved = await changeMember(id, changes)
  track('member-update')
  return saved
}

/**
 * Ends a person's access to the business. Their time, their role and their rates stay.
 */
export async function archiveMember(id: number): Promise<Member> {
  const saved = await changeMember(id, { archived: true })
  track('member-archive')
  return saved
}

/**
 * Lets a person back in, with the role and the rates they had.
 */
export async function restoreMember(id: number): Promise<Member> {
  const saved = await changeMember(id, { archived: false })
  track('member-restore')
  return saved
}

/**
 * Returns a function that waits for a change to a person, shows its reply in the list of everybody, and marks every
 * list of people as old. The reply goes in first, so that an old rate never shows after a save.
 */
export function useKeepMember(): (change: Promise<Member>) => Promise<Member> {
  const client = useQueryClient()
  return useCallback(
    async (change) => {
      // Another business can be open by the time the reply is in, so the lists to change are settled now.
      const [members, users] = [accountKey('members'), accountKey('users')]
      const saved = await change
      // A load that began before the change would bring the old person back.
      await client.cancelQueries({ queryKey: members })
      client.setQueryData<Member[]>([...members, 'list', 'all'], (list) => list?.map((member) => (member.id === saved.id ? saved : member)))
      void client.invalidateQueries({ queryKey: members })
      void client.invalidateQueries({ queryKey: users })
      return saved
    },
    [client],
  )
}

/**
 * The people of the business, in the order of their names.
 */
export function useMembers(status: MemberStatus = 'active', options?: ReadOptions) {
  return useAccountQuery(['members', 'list', status], () => listMembers(status), options)
}

/**
 * What the signed-in person may do in the open business. The owner is known from the business itself, so an
 * owner never waits for the list of people.
 */
export function useRole(): MyRole {
  const { me, isOwner } = useAccount()
  const members = useMembers('active', { enabled: Boolean(me) && !isOwner })
  if (isOwner) return { role: 'owner', canManage: true, isLoading: false }
  const role = (me && members.data?.find((member) => member.is_me)?.role) ?? null
  return { role, canManage: role === 'owner' || role === 'admin', isLoading: !me || members.isPending }
}
