//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useContext, useState, type ReactNode } from 'react'
import { Archive, Mail, Pencil, Users } from 'lucide-react'
import { useAccount, useRefresh } from '../../api/core'
import { archiveMember, restoreMember, saveMember, useKeepMember, useMembers, type Member } from '../../api/members'
import { realTime } from '../../api/normalize'
import type { Invite } from '../../api/types'
import { deleteInvite, useInvites, useUsers } from '../../api/users'
import { Pill, PillLink } from '../../design/buttons'
import { FigureField } from '../../design/fields'
import { Columns, RowGroup } from '../../design/groups'
import { Avatar, PenWord } from '../../design/marks'
import { Menu, type MenuItem } from '../../design/menu'
import { readCents, writeCents } from '../../design/numbers'
import { useOverlay } from '../../design/overlays'
import { ListRow } from '../../design/rows'
import { Screen } from '../../design/screen'
import { EmptyState, ErrorState, FormError, LoadingState } from '../../design/states'
import { DataTable, type Column } from '../../design/table'
import { errorMessage, fieldError } from '../../lib/api'
import { formatDateBrief, isToday, parseMoment } from '../../lib/dates'
import { currencySymbol, MoneyFormatContext, useCents } from '../../lib/money'
import { decodeEntities, fullName, plural } from '../../lib/text'
import { useMedia, WIDE } from '../../lib/useMedia'
import { explain } from './accountActions'
import { ManagersOnly, ROLE_NAMES } from './parts'
import { PersonSheet } from './PersonSheet'

const TITLE = 'People'

/**
 * Writes a moment from the server as a short day, or nothing when there is none.
 */
function day(value: string | null | undefined): string {
  const moment = parseMoment(realTime(value))
  return moment ? formatDateBrief(moment) : ''
}

/**
 * Says when a person last used the business, or nothing for somebody who never has.
 */
function lastHere(value: string | null | undefined): string {
  const moment = parseMoment(realTime(value))
  if (!moment) return ''
  return `Last here ${isToday(moment) ? 'today' : formatDateBrief(moment)}`
}

/**
 * Who is in the business, what each person may do, and what an hour of their work costs a client.
 */
export function UsersScreen() {
  return (
    <ManagersOnly title={TITLE} back="/more" width="wide">
      <People />
    </ManagersOnly>
  )
}

/**
 * Picks the view: the rate of a person who works alone, or the table of a team. It waits for the people and the
 * invites, so that a team never sees the other view first.
 */
function People() {
  const members = useMembers('all')
  const invites = useInvites()
  const [wasTeam, setWasTeam] = useState(false)
  const people = members.data

  // Invites that failed to load count as loading again during a new try. The people stay on screen then, and with them
  // what was typed in an open sheet.
  const isReady = people !== undefined && (invites.data !== undefined || invites.isFetchedAfterMount)
  const isAlone = people?.length === 1 && !people[0].archived_at && invites.data?.length === 0
  // An invite is gone from its list as soon as the person joins. The team stays on screen until the list of people is
  // in as well, or two people would read "Just you, for now."
  const isTeam = !isAlone || (wasTeam && (members.isFetching || invites.isFetching))
  if (isReady && isTeam !== wasTeam) setWasTeam(isTeam)

  if (!people || !isReady) {
    return (
      <Screen title={TITLE} width="wide" back="/more">
        {members.isError ? (
          <ErrorState message={errorMessage(members.error, 'We could not load the people. Please try again.')} onRetry={() => void members.refetch()} />
        ) : (
          <LoadingState text="Getting everyone…" />
        )}
      </Screen>
    )
  }
  if (!isTeam) return <SoloView person={people[0]} />
  return <TeamView people={people} invites={invites.data} inviteError={invites.error} onRetryInvites={() => void invites.refetch()} />
}

/**
 * The screen of somebody who works alone. They need one thing here, so their rate is the figure of the screen.
 */
function SoloView({ person }: { person: Member }) {
  const overlay = useOverlay()
  const keep = useKeepMember()
  const format = useContext(MoneyFormatContext)
  const [typed, setTyped] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [formProblem, setFormProblem] = useState('')
  const [busy, setBusy] = useState(false)

  const rate = person.default_rate_cents ?? 0
  const text = typed ?? (rate > 0 ? writeCents(rate, format) : '')
  const reading = readCents(text, format)
  const differs = Boolean(reading.problem) || (reading.value ?? 0) !== rate

  /** Saves the rate and stays on the screen. */
  async function save() {
    if (busy || !differs) return
    setProblem(reading.problem)
    setFormProblem('')
    if (reading.problem) return
    const sent = typed
    setBusy(true)
    try {
      await keep(saveMember(person.id, { default_rate_cents: reading.value ?? 0 }))
      // What was typed while the save ran is not stored yet, so it stays in the field.
      setTyped((now) => (now === sent ? null : now))
      overlay.toast('Your rate is saved.')
    } catch (error) {
      const refused = fieldError(error, 'default_rate_cents')
      if (refused) setProblem(refused)
      else setFormProblem(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <Screen
        title={TITLE}
        headline="Just you, for now."
        width="wide"
        back="/more"
        hero={
          <div className="mt-[18px] max-w-[560px]">
            {/* The field has this name already, so a screen reader does not need it twice. */}
            <p aria-hidden="true" className="t-label text-ink">
              Your hourly rate
            </p>
            <FigureField
              label="Your hourly rate"
              suffix="an hour"
              symbol={currencySymbol(format)}
              value={text}
              problem={problem}
              onChange={(next) => {
                setTyped(next)
                setProblem(null)
              }}
            />
            <p className="t-body mt-3 text-ink2">
              {rate > 0 ? 'What you charge for an hour, unless a project or a task says otherwise.' : 'Set what an hour of your work costs. You can change it any time.'}
            </p>
          </div>
        }
        bottomFills
        bottom={
          <div className="flex w-full flex-col gap-2.5">
            <FormError>{formProblem}</FormError>
            <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
              <Pill type="submit" variant="main" size="big" busy={busy} disabled={!differs} data-testid="rate-save">
                Save rate
              </Pill>
              <InviteLink />
            </div>
          </div>
        }
      >
        <Columns>
          <RowGroup title="You">
            <ListRow title={`${person.name} (you)`} subtitle={person.email} leading={<Avatar name={person.name} />} trailing={<span className="t-label text-ink2">{ROLE_NAMES[person.role]}</span>} />
          </RowGroup>
          <EmptyState
            icon={<Users size={22} strokeWidth={2.4} aria-hidden="true" />}
            title="Working with someone?"
            message="Invite a partner, a bookkeeper or someone who tracks time for you. You pick what they can see."
            className="!pt-0.5"
          />
        </Columns>
      </Screen>
    </form>
  )
}

/**
 * The way to the invite form. It is the main button only where nothing else on the screen is saved.
 */
function InviteLink({ isMain }: { isMain?: boolean }) {
  return (
    <PillLink to="/settings/users/add" variant={isMain ? 'main' : 'plain'} size="big" icon={<Mail size={19} strokeWidth={2.5} aria-hidden="true" />} data-testid="invite">
      Invite someone
    </PillLink>
  )
}

interface TeamViewProps {
  /** Everybody, archived people too. */
  people: Member[]
  /** The open invites. Undefined when they did not load. */
  invites: Invite[] | undefined
  /** Why the invites did not load. Null during a new try. */
  inviteError: unknown
  onRetryInvites: () => void
}

/**
 * The screen of a business with more than one person: the table of who works in it, then the invites and the
 * people who have left.
 */
function TeamView({ people, invites, inviteError, onRetryInvites }: TeamViewProps) {
  const { account } = useAccount()
  const overlay = useOverlay()
  const refresh = useRefresh()
  const keep = useKeepMember()
  const cents = useCents()
  const isWide = useMedia(WIDE)
  // Only for when somebody was last here. The table does not wait for it, and shows nothing when it fails.
  const users = useUsers()
  const [editing, setEditing] = useState<Member | null>(null)

  const business = decodeEntities(account?.name) || 'this business'
  const archived = people.filter((person) => person.archived_at)
  const active = people.filter((person) => !person.archived_at)
  // The server sorts by name, and the owner goes first.
  const sorted = [...active.filter((person) => person.role === 'owner'), ...active.filter((person) => person.role !== 'owner')]

  /** Ends a person's access after asking. */
  async function archive(person: Member) {
    const sure = await overlay.confirm({
      title: `Archive ${person.name}?`,
      message: `They can no longer open ${business}. The time they tracked stays.`,
      confirm: 'Archive',
      danger: true,
    })
    if (!sure) return
    try {
      await overlay.busy('Archiving…', keep(archiveMember(person.id)))
    } catch (error) {
      await explain(overlay, error)
      return
    }
    overlay.toast(`${person.name} has been archived.`)
  }

  /** Lets a person back in. It takes nothing away, so it does not ask. */
  async function restore(person: Member) {
    try {
      await overlay.busy('Restoring…', keep(restoreMember(person.id)))
    } catch (error) {
      await explain(overlay, error)
      return
    }
    overlay.toast(`${person.name} is back.`)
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
    // The person can have joined a moment ago, so the people are loaded again too.
    await Promise.all([refresh('users'), refresh('members')])
    overlay.toast('The invite has been cancelled.')
  }

  /** Lists what can be done with a person. The owner cannot be archived, and nobody can lock themselves out. */
  function actions(person: Member): MenuItem[] {
    const edit: MenuItem = { id: 'edit', label: 'Edit', icon: <Pencil size={17} strokeWidth={2.4} />, onSelect: () => setEditing(person) }
    if (person.role === 'owner' || person.is_me) return [edit]
    return [edit, { id: 'archive', label: 'Archive', icon: <Archive size={17} strokeWidth={2.4} />, onSelect: () => void archive(person) }]
  }

  // The short columns give way in a smaller window, so that names and addresses keep their room.
  const columns: Column<Member>[] = [
    {
      id: 'name',
      title: 'Name',
      cell: (person) => {
        const seen = lastHere(users.data?.find((user) => user.id === person.user_id)?.last_activity)
        return <PersonCell person={person} facts={isWide ? [person.email, seen] : [ROLE_NAMES[person.role], person.email]} />
      },
    },
    { id: 'role', title: 'Role', width: isWide ? 'clamp(88px, 17vw - 64px, 180px)' : undefined, hidesWhenNarrow: true, cell: (person) => ROLE_NAMES[person.role] },
    {
      id: 'rate',
      title: 'Hourly rate',
      align: 'right',
      width: isWide ? 'clamp(132px, 9.7vw + 45px, 184px)' : undefined,
      cell: (person) => (person.default_rate_cents ? cents(person.default_rate_cents) : <span className="t-label text-ink2">No rate</span>),
    },
    { id: 'menu', title: 'More', hidesTitle: true, align: 'right', width: isWide ? '76px' : undefined, cell: (person) => <Menu label={`More for ${person.name}`} items={actions(person)} /> },
  ]

  return (
    <Screen
      title={TITLE}
      headline="Who does the work."
      width="wide"
      back="/more"
      hero={
        <p className="t-body mt-2 text-ink2">
          {plural(active.length, 'person', 'people')} can open {business}.
        </p>
      }
      bottom={<InviteLink isMain />}
    >
      <section className="w-full">
        <header className="flex min-h-10 items-end gap-2 pb-[9px]">
          <h2 className="t-card-title text-ink">People</h2>
          <span className="t-label text-ink2">{active.length}</span>
        </header>
        <div className="border-t-[1.5px] border-rule2">
          <DataTable label="People" columns={columns} rows={sorted} rowKey={(person) => person.id} rowLabel={(person) => `Edit ${person.name}`} onRowPress={setEditing} />
        </div>
      </section>
      {(!invites || invites.length > 0 || archived.length > 0) && (
        <Columns className="max-lg:!grid-cols-1">
          {!invites ? (
            <RowGroup title="Invited">
              {inviteError ? (
                <ErrorState message={errorMessage(inviteError, 'We could not load the invites. Please try again.')} onRetry={onRetryInvites} className="my-3" />
              ) : (
                <LoadingState text="Getting the invites…" />
              )}
            </RowGroup>
          ) : (
            invites.length > 0 && (
              <RowGroup title="Invited" detail={String(invites.length)}>
                {invites.map((invite) => (
                  <InviteRow key={invite.id} invite={invite} onCancel={() => void cancelInvite(invite)} />
                ))}
              </RowGroup>
            )
          )}
          {archived.length > 0 && (
            <RowGroup title="Archived" detail={String(archived.length)}>
              {archived.map((person) => (
                <ArchivedRow key={person.id} person={person} onRestore={() => void restore(person)} />
              ))}
            </RowGroup>
          )}
        </Columns>
      )}
      {editing && <PersonSheet person={editing} onClose={() => setEditing(null)} />}
    </Screen>
  )
}

/**
 * Joins the short facts of a second line with dots, and leaves out the empty ones.
 */
function joinFacts(facts: string[]): string {
  return facts.filter(Boolean).join(' · ')
}

/**
 * A person in the table: their picture and name, and a quiet line under it.
 */
function PersonCell({ person, facts }: { person: Member; facts: string[] }) {
  return (
    <span className="flex items-center gap-[11px]" data-testid={`person-${person.id}`}>
      <Avatar name={person.name} />
      <span className="min-w-0 flex-1">
        <span className="t-name flex text-ink">
          <span className="truncate">{person.name}</span>
          {/* A long name is cut before this word, which says more than the end of a name. */}
          {person.is_me && <span className="shrink-0 whitespace-pre"> (you)</span>}
        </span>
        <span className="t-meta mt-1 block truncate text-ink2">{joinFacts(facts)}</span>
      </span>
    </span>
  )
}

interface SmallRowProps {
  name: ReactNode
  /** The name the picture is drawn from. */
  pictureOf: string
  detail: string
  children: ReactNode
  testId: string
}

/**
 * A person who is not in the table, with what can be done about them at the end.
 */
function SmallRow({ name, pictureOf, detail, children, testId }: SmallRowProps) {
  return (
    <div data-testid={testId}>
      {/* The dates come last, so the line wraps as often as it must. */}
      <ListRow className="[&_.t-meta]:line-clamp-none" title={name} subtitle={<span className="[overflow-wrap:anywhere]">{detail}</span>} leading={<Avatar name={pictureOf} />} trailing={children} />
    </div>
  )
}

/**
 * Someone who was invited and has not joined yet: what they will be able to do, when the invite went out, and the way
 * to cancel it.
 */
function InviteRow({ invite, onCancel }: { invite: Invite; onCancel: () => void }) {
  const name = fullName(invite.first_name, invite.last_name) || invite.email
  const sent = day(invite.created_at)
  const until = day(invite.expires_at)
  const dates = [sent && `Sent ${sent}`, until && `open until ${until}`].filter(Boolean).join(', ')
  return (
    <SmallRow testId={`invite-${invite.id}`} name={name} pictureOf={name} detail={joinFacts([invite.email, ROLE_NAMES[invite.role], dates])}>
      <span className="flex flex-col items-end gap-1 py-1 xl:flex-row xl:items-center xl:gap-3">
        <PenWord tone="blue">Pending</PenWord>
        <Pill variant="danger" size="small" onClick={onCancel} aria-label={`Cancel the invite for ${name}`} data-testid={`cancel-invite-${invite.id}`}>
          Cancel
        </Pill>
      </span>
    </SmallRow>
  )
}

/**
 * Someone who can no longer open the business, and the way to let them back in.
 */
function ArchivedRow({ person, onRestore }: { person: Member; onRestore: () => void }) {
  const since = day(person.archived_at)
  return (
    <SmallRow testId={`archived-${person.id}`} name={<span className="text-ink2">{person.name}</span>} pictureOf={person.name} detail={joinFacts([person.email, `Archived ${since}. Their time is kept.`])}>
      <Pill size="small" onClick={onRestore} aria-label={`Restore ${person.name}`} data-testid={`restore-${person.id}`}>
        Restore
      </Pill>
    </SmallRow>
  )
}
