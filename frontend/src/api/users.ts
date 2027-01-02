//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { track } from '../lib/analytics'
import { api } from '../lib/api'
import { decodeEntities } from '../lib/text'
import type { GivenRole } from './members'
import { cleanUser, orEmpty } from './normalize'
import { useAccountQuery, type ReadOptions } from './query'
import type { Invite, User } from './types'

/** Who to invite, and the note to send along. */
export interface InviteInput {
  first_name: string
  last_name: string
  email: string
  /** Always sent, because the server makes an admin of somebody who is invited without one. */
  role: GivenRole
  message?: string
}

/**
 * Shows an invitation as it was typed. The server stores the note escaped, with `<br>` for line breaks.
 */
function cleanInvite(raw: Invite): Invite {
  return { ...raw, first_name: decodeEntities(raw.first_name), last_name: decodeEntities(raw.last_name), message: decodeEntities((raw.message ?? '').replace(/<br\s*\/?>/gi, '\n')) }
}

/**
 * Gets the people who can open the business. The owner is the one whose id is the business's `owner_id`.
 */
export async function listUsers(): Promise<User[]> {
  return orEmpty(await api.get<User[] | null>('/users')).map(cleanUser)
}

/**
 * Gets the invitations that are still waiting for an answer.
 */
export async function listInvites(): Promise<Invite[]> {
  return orEmpty(await api.get<Invite[] | null>('/users/invite')).map(cleanInvite)
}

/**
 * Invites someone to the business. Someone who already uses Skyclerk joins at once, and shows among the
 * people. Anyone else gets an email, and shows among the invitations until they sign up.
 */
export async function inviteUser(input: InviteInput): Promise<void> {
  await api.post('/users/invite', { first_name: input.first_name.trim(), last_name: input.last_name.trim(), email: input.email.trim(), role: input.role, message: (input.message ?? '').trim() })
  track('user-invite')
}

/**
 * Takes back an invitation.
 */
export async function deleteInvite(id: number): Promise<void> {
  await api.delete(`/user-invite/${id}`)
  track('user-invite-delete')
}

/**
 * The people who can open the business.
 */
export function useUsers(options?: ReadOptions) {
  return useAccountQuery(['users', 'list'], listUsers, options)
}

/**
 * The invitations still waiting for an answer.
 */
export function useInvites(options?: ReadOptions) {
  return useAccountQuery(['users', 'invites'], listInvites, options)
}
