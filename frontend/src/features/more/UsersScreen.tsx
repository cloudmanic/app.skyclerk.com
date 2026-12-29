//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { Mail, Users } from 'lucide-react'
import { useAccount, useRefresh } from '../../api/core'
import type { Invite, User } from '../../api/types'
import { deleteInvite, deleteUser, useInvites, useUsers } from '../../api/users'
import { Pill, PillLink } from '../../design/buttons'
import { Columns, RowGroup } from '../../design/groups'
import { Avatar, PenWord } from '../../design/marks'
import { useOverlay } from '../../design/overlays'
import { ListRow } from '../../design/rows'
import { Screen } from '../../design/screen'
import { EmptyState, ErrorState, LoadingState } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { formatDateBrief, parseMoment } from '../../lib/dates'
import { fullName } from '../../lib/text'
import { explain } from './accountActions'
import { listName, LooseText } from './parts'

/**
 * Says whether removing a person can be offered. Removing the owner or the person asking would lock them
 * out of the account, and the server would let it happen.
 */
export function canRemove(user: User, meId: number | undefined, ownerId: number | undefined): boolean {
  if (!meId || !ownerId) return false
  return user.id !== meId && user.id !== ownerId
}

/**
 * Writes a moment from the server as a short day, or nothing when there is none.
 */
function day(value: string | null | undefined): string {
  const moment = parseMoment(value)
  return moment ? formatDateBrief(moment) : ''
}

/**
 * Who can open this account, the open invites, and the way to invite someone.
 */
export function UsersScreen() {
  const { me, account } = useAccount()
  const overlay = useOverlay()
  const refresh = useRefresh()
  const users = useUsers()
  const invites = useInvites()

  /** Takes a person off the account after asking. */
  async function removeUser(user: User) {
    const name = listName(user)
    const sure = await overlay.confirm({ title: `Remove ${name}?`, message: 'They can no longer open these books. Their entries stay.', confirm: 'Remove', danger: true })
    if (!sure) return
    try {
      await overlay.busy('Removing…', deleteUser(user.id))
    } catch (error) {
      await explain(overlay, error)
      return
    }
    await refresh('users')
    overlay.toast(`${name} has been removed.`)
  }

  /** Withdraws an invite after asking. */
  async function cancelInvite(invite: Invite) {
    const sure = await overlay.confirm({ title: 'Cancel this invite?', message: `The link in the email to ${invite.email} stops working.`, confirm: 'Cancel invite', cancel: 'Keep it', danger: true })
    if (!sure) return
    try {
      await overlay.busy('Cancelling…', deleteInvite(invite.id))
    } catch (error) {
      await explain(overlay, error)
      return
    }
    await refresh('users')
    overlay.toast('The invite has been cancelled.')
  }

  const failed = users.error ?? invites.error
  const people = users.data
  const pending = invites.data

  return (
    <Screen
      title="Users"
      trailing={account?.name}
      width="wide"
      back="/more"
      bottom={
        <PillLink to="/settings/users/add" variant="main" size="big" icon={<Mail size={19} strokeWidth={2.5} aria-hidden="true" />} data-testid="invite">
          Invite someone
        </PillLink>
      }
    >
      {failed ? (
        <ErrorState
          message={errorMessage(failed, 'We could not load the people. Please try again.')}
          onRetry={() => {
            void users.refetch()
            void invites.refetch()
          }}
        />
      ) : !people || !pending ? (
        <LoadingState text="Loading the people…" />
      ) : (
        <>
          <Columns>
            <RowGroup title="People" detail={String(people.length)}>
              {people.map((user) => (
                <PersonRow key={user.id} user={user} isMe={user.id === me?.id} isOwner={user.id === account?.owner_id} canRemove={canRemove(user, me?.id, account?.owner_id)} onRemove={() => void removeUser(user)} />
              ))}
            </RowGroup>
            {pending.length > 0 ? (
              <RowGroup title="Invited" detail={String(pending.length)}>
                {pending.map((invite) => (
                  <InviteRow key={invite.id} invite={invite} onCancel={() => void cancelInvite(invite)} />
                ))}
              </RowGroup>
            ) : (
              people.length <= 1 && <EmptyState icon={<Users size={22} strokeWidth={2.4} aria-hidden="true" />} title="Just you so far" message="Invite your partner or your bookkeeper, and keep the books together." />
            )}
          </Columns>
          <LooseText>Everyone here can see and change all entries. Account settings and billing stay with the owner.</LooseText>
        </>
      )}
    </Screen>
  )
}

interface PersonRowProps {
  user: User
  isMe: boolean
  isOwner: boolean
  canRemove: boolean
  onRemove: () => void
}

/**
 * One person on the account, with who they are in it and, for anyone but the owner and the reader, the way to remove them.
 */
function PersonRow({ user, isMe, isOwner, canRemove: removable, onRemove }: PersonRowProps) {
  const name = listName(user)
  const seen = day(user.last_activity)
  return (
    <div data-testid={`user-${user.id}`}>
      <ListRow
        title={isMe ? `${name} (you)` : name}
        subtitle={
          <>
            <span className="block truncate">{user.email}</span>
            {seen && <span className="block">Last here {seen}</span>}
          </>
        }
        leading={<Avatar name={name} />}
        trailing={
          <>
            {isOwner && <PenWord tone="green">Owner</PenWord>}
            {removable && (
              <Pill variant="danger" size="small" onClick={onRemove} aria-label={`Remove ${name}`} data-testid={`remove-user-${user.id}`}>
                Remove
              </Pill>
            )}
          </>
        }
      />
    </div>
  )
}

/**
 * Someone who was invited and has not joined yet, with when the invite went out and the way to cancel it.
 */
function InviteRow({ invite, onCancel }: { invite: Invite; onCancel: () => void }) {
  const name = fullName(invite.first_name, invite.last_name) || invite.email
  const sent = day(invite.created_at)
  const until = day(invite.expires_at)
  const dates = [sent && `Sent ${sent}`, until && `open until ${until}`].filter(Boolean).join(', ')
  return (
    <div data-testid={`invite-${invite.id}`}>
      <ListRow
        title={name}
        subtitle={
          <>
            <span className="block truncate">{invite.email}</span>
            {dates && <span className="block">{dates}</span>}
          </>
        }
        leading={<Avatar name={name} />}
        trailing={
          <span className="flex flex-col items-end gap-1 py-1">
            <PenWord tone="blue">Pending</PenWord>
            <Pill variant="danger" size="small" onClick={onCancel} aria-label={`Cancel the invite for ${name}`} data-testid={`cancel-invite-${invite.id}`}>
              Cancel
            </Pill>
          </span>
        }
      />
    </div>
  )
}
