//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { Fragment, useEffect, useRef } from 'react'
import { Archive, ArchiveRestore, FileText, Pencil, Plus, Trash2 } from 'lucide-react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { useClientPeople } from '../../api/client-people'
import { contactName, useContact } from '../../api/contacts'
import type { Contact } from '../../api/types'
import { Pill, PillLink, TextLink } from '../../design/buttons'
import { Columns, RowGroup, Slip } from '../../design/groups'
import { Menu } from '../../design/menu'
import { ListRow, ROW_PRESS, TotalsStrip, type TotalItem } from '../../design/rows'
import { Screen } from '../../design/screen'
import { ErrorState, LoadingState, SectionState } from '../../design/states'
import { ApiError, errorMessage } from '../../lib/api'
import { formatDate, parseMoment } from '../../lib/dates'
import { useCents } from '../../lib/money'
import { addressLines, emailLink, personName, phoneLink } from '../more/contactForm'
import { HeroPerson, ManagersOnly } from '../more/parts'
import { formAddress, listAddress } from './addresses'
import { useClientActions } from './clientActions'
import { ClientProjects } from './ClientProjects'
import { personLabel } from './people'

const LOADING = 'Loading the client…'

/**
 * The page of a client, for the owner and admins.
 */
export function ClientScreen() {
  const [params] = useSearchParams()
  return (
    <ManagersOnly title="Client" back={listAddress(params)} width="wide" loadingText={LOADING} errorText="We could not load the client. Please try again.">
      <ClientLoader />
    </ManagersOnly>
  )
}

/**
 * Says whether an error means that the contact does not exist. The server answers that with a plain refusal.
 */
function isMissing(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || (error.status === 400 && /not found/i.test(error.message)))
}

/**
 * Loads the client the address names. A contact that is not a client has no page, so it opens in its form.
 */
function ClientLoader() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const clientId = /^\d+$/.test(id) && Number(id) > 0 ? Number(id) : null
  const client = useContact(clientId)
  const back = listAddress(params)
  // A client the server no longer has must not be shown from the copy that was loaded before.
  const isGone = clientId === null || isMissing(client.error)

  if (client.data && !isGone) {
    if (client.data.is_client) return <ClientPage client={client.data} />
    // The copy can be from before the contact became a client, so the newest one decides.
    if (!client.isFetching) return <Navigate to={formAddress(client.data.id, params)} replace />
  }
  return (
    <Screen title="Client" back={back} width="wide">
      {isGone ? (
        <div className="flex flex-col items-start gap-5">
          <ErrorState message="We could not find that client." />
          <PillLink to={back}>Back to your clients</PillLink>
        </div>
      ) : client.isError ? (
        <ErrorState message={errorMessage(client.error, 'We could not load the client. Please try again.')} onRetry={() => void client.refetch()} />
      ) : (
        <LoadingState text={LOADING} />
      )}
    </Screen>
  )
}

/**
 * Everything about one client: who it is, what can be done with it, its people and where its invoices go.
 */
function ClientPage({ client }: { client: Contact }) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const actions = useClientActions()
  const name = contactName(client) || 'No name'
  const form = formAddress(client.id, params)
  const archived = parseMoment(client.archived_at)
  const isArchived = archived !== null
  const isRestoring = useRef(false)
  const buttons = useRef<HTMLDivElement>(null)

  /** Deletes the client, and goes back to the list when it is gone. */
  async function remove() {
    if (await actions.remove(client)) void navigate(listAddress(params), { replace: true })
  }

  // The note goes away with its Restore button, so the menu button takes the keyboard from it.
  useEffect(() => {
    if (isArchived || !isRestoring.current) return
    isRestoring.current = false
    buttons.current?.querySelector<HTMLElement>('[aria-haspopup="menu"]')?.focus()
  }, [isArchived])

  /** Brings the client back from the note. */
  function restore() {
    isRestoring.current = true
    void actions.restore(client)
  }

  return (
    <Screen
      title={name}
      width="wide"
      back={listAddress(params)}
      hidesHeadline
      hero={
        <>
          <HeroPerson name={name} detail={<ClientReach client={client} />} url={client.avatar_url} big />
          <div className="mt-5 flex flex-wrap items-end gap-x-9 gap-y-5">
            {/* No invoice can be made yet, and a figure that is always nothing would say that everything is paid. */}
            <ClientFigures client={client} hasInvoices={false} />
            <div ref={buttons} className="flex flex-wrap items-center gap-2.5 max-lg:w-full lg:ml-auto">
              <NewProjectLink client={client} />
              <PillLink to={form} icon={<Pencil size={17} strokeWidth={2.4} aria-hidden="true" />} data-testid="edit-client">
                Edit
              </PillLink>
              <Menu
                label={`More for ${name}`}
                size="regular"
                items={[
                  archived
                    ? { id: 'restore', label: 'Restore', icon: <ArchiveRestore size={17} strokeWidth={2.4} aria-hidden="true" />, onSelect: () => void actions.restore(client) }
                    : { id: 'archive', label: 'Archive', icon: <Archive size={17} strokeWidth={2.4} aria-hidden="true" />, onSelect: () => void actions.archive(client) },
                  { id: 'delete', label: 'Delete', icon: <Trash2 size={17} strokeWidth={2.4} aria-hidden="true" />, danger: true, onSelect: () => void remove() },
                ]}
              />
            </div>
          </div>
        </>
      }
    >
      {archived && (
        <Slip>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3" data-testid="archived-note">
            <p className="t-body max-w-prose">Archived on {formatDate(archived)}. Their history is all here. Bring them back to start a new project.</p>
            <Pill size="small" onClick={restore}>
              Restore
            </Pill>
          </div>
        </Slip>
      )}
      <Columns className="max-lg:!grid-cols-1">
        <ClientProjects clientId={client.id} />
        <div className="flex min-w-0 flex-col gap-[26px]">
          <ClientPeople client={client} form={form} />
          <ClientAddress client={client} form={form} />
        </div>
      </Columns>
    </Screen>
  )
}

/**
 * The quiet line under the name: the person at the company, and the email and the phone number as links.
 */
function ClientReach({ client }: { client: Contact }) {
  const person = client.name.trim() ? personName(client) : ''
  const parts: Array<[text: string, link: string | null]> = [
    [person, null],
    [client.email.trim(), emailLink(client.email)],
    [client.phone.trim(), phoneLink(client.phone)],
  ]
  return parts
    .filter(([text]) => text)
    .map(([text, link], index) => (
      <Fragment key={text}>
        {index > 0 && ' · '}
        {link ? (
          <a href={link} className="hover:underline">
            {text}
          </a>
        ) : (
          text
        )}
      </Fragment>
    ))
}

/**
 * What a client can still be billed for and, when the business has invoices, what it owes. What is late is told in red,
 * and only when there is some.
 */
export function ClientFigures({ client, hasInvoices = true }: { client: Contact; hasInvoices?: boolean }) {
  const cents = useCents()
  const { unbilled_cents: unbilled = 0, outstanding_cents: outstanding = 0, late_cents: late = 0 } = client
  const items: TotalItem[] = [{ label: 'unbilled', text: cents(unbilled) }]
  if (hasInvoices) items.push({ label: 'outstanding', text: cents(outstanding) })
  if (hasInvoices && late > 0) items.push({ label: 'late', text: cents(late), flow: 'out' })
  return <TotalsStrip items={items} />
}

/**
 * The way to a new project for a client. An archived client has none, because the server refuses it.
 */
export function NewProjectLink({ client }: { client: Contact }) {
  if (client.archived_at) return null
  return (
    <PillLink to={`/projects/new?client=${client.id}`} variant="main" icon={<Plus size={18} strokeWidth={3} aria-hidden="true" />} className="max-lg:w-full">
      New project
    </PillLink>
  )
}

/**
 * The way to a new invoice for a client. An archived client keeps it, because the last bill often goes out after the
 * work is done.
 */
export function NewInvoiceLink({ client }: { client: Contact }) {
  return (
    <PillLink to={`/invoices/new?client=${client.id}`} icon={<FileText size={17} strokeWidth={2.4} aria-hidden="true" />}>
      New invoice
    </PillLink>
  )
}

/**
 * Who gets the invoices: the contact first, then the others. A row opens the form, where they are changed.
 */
function ClientPeople({ client, form }: { client: Contact; form: string }) {
  const people = useClientPeople(client.id)
  const others = people.data
  return (
    <RowGroup title="People" detail={others && String(others.length + 1)}>
      <PersonRow name={personName(client) || contactName(client) || 'No name'} detail={client.email.trim() || 'No email yet'} getsInvoices={Boolean(client.email.trim())} form={form} />
      {others?.map((person) => (
        <PersonRow
          key={person.id}
          name={personLabel(person)}
          detail={[person.title, personLabel(person) !== person.email && person.email].filter(Boolean).join(' · ')}
          getsInvoices={person.invoice_to}
          form={form}
        />
      ))}
      {!others && <SectionState onRetry={people.isError ? () => void people.refetch() : undefined} />}
    </RowGroup>
  )
}

/**
 * One person at a client.
 */
function PersonRow({ name, detail, getsInvoices, form }: { name: string; detail: string; getsInvoices: boolean; form: string }) {
  return (
    <Link to={form} className={ROW_PRESS}>
      <ListRow title={name} subtitle={detail} trailing={getsInvoices && <span className="t-meta shrink-0 text-ink2">Gets invoices</span>} />
    </Link>
  )
}

/**
 * Where the invoices of a client are addressed to, as it stands on a letter.
 */
function ClientAddress({ client, form }: { client: Contact; form: string }) {
  const lines = addressLines(client)
  return (
    <RowGroup title="Billing address">
      {lines.length > 0 ? (
        <address className="t-body flex flex-col py-3.5 text-ink not-italic" data-testid="client-address">
          {lines.map((line, index) => (
            <span key={index}>{line}</span>
          ))}
        </address>
      ) : (
        <p className="t-body flex min-h-[58px] flex-wrap items-center gap-x-2.5 py-2 text-ink2">
          No address yet. It prints on their invoices.
          <TextLink to={form}>Add one</TextLink>
        </p>
      )}
    </RowGroup>
  )
}
