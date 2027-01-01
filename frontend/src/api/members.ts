//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { api } from '../lib/api'
import { useAccount } from './core'
import { useAccountQuery, type ReadOptions } from './query'

/** What a person may do in a business. The owner and admins manage it. A member tracks time. */
export type Role = 'owner' | 'admin' | 'member'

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

/** The role of the signed-in person in the open business. */
export interface MyRole {
  /** Null until it is known, and when it could not be loaded. */
  role: Role | null
  /** True for the owner and for admins. False until it is known. */
  canManage: boolean
  isLoading: boolean
}

/**
 * Gets the people of the business. It asks for the most that one page can hold, so nobody is left out.
 */
export async function listMembers(status: MemberStatus = 'active'): Promise<Member[]> {
  return (await api.get<Member[] | null>('/members', { query: { status, limit: 500 } })) ?? []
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
