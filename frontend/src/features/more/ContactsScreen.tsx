//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useCallback, useEffect, useState } from 'react'
import { ChevronRight, Contact as ContactIcon, Plus, Search } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { contactName, useContactsInfinite, type ContactKind } from '../../api/contacts'
import type { Contact } from '../../api/types'
import { LoadMore, PillLink, WordTabs, type Segment } from '../../design/buttons'
import { SearchField } from '../../design/fields'
import { Avatar, LabelChip } from '../../design/marks'
import { ListRow, ROW_PRESS } from '../../design/rows'
import { Screen } from '../../design/screen'
import { EmptyState, ErrorState, LoadingState } from '../../design/states'
import { DataTable, type Column } from '../../design/table'
import { errorMessage } from '../../lib/api'
import { formatDate, parseMoment } from '../../lib/dates'
import { useCents } from '../../lib/money'
import { plural } from '../../lib/text'
import { contactAddress, newContactAddress, readTab, type ContactTab } from '../clients/addresses'
import { contactDetail, personName } from './contactForm'
import { ManagersOnly } from './parts'

/** How long typing must pause before the server is asked, so a name is not searched letter by letter. */
export const SEARCH_PAUSE_MS = 300

const TITLE = 'Clients & contacts'
const LOADING = 'Loading your clients…'
const FAILED = 'We could not load your clients. Please try again.'

const TABS: Array<Segment<ContactTab>> = [
  { value: 'clients', label: 'Clients' },
  { value: 'everyone', label: 'Everyone' },
  { value: 'archived', label: 'Archived' },
]

/** What the list asks for and says on one tab. */
interface TabWords {
  kind: ContactKind
  searchLabel: string
  count: (total: number) => string
  /** The button that adds somebody. */
  add?: string
  emptyTitle: string
  emptyMessage: string
  /** What to do when nobody has the name. */
  notFound: string
}

const WORDS: Record<ContactTab, TabWords> = {
  clients: {
    kind: 'clients',
    searchLabel: 'Search clients',
    count: (total) => plural(total, 'client'),
    add: 'New client',
    emptyTitle: 'No clients yet',
    emptyMessage: 'Add the people you do work for. A contact becomes a client when it gets its first project, too.',
    notFound: 'Try a shorter word, or look under Everyone.',
  },
  everyone: {
    kind: 'all',
    searchLabel: 'Search contacts',
    count: (total) => plural(total, 'contact'),
    add: 'New contact',
    emptyTitle: 'No contacts yet',
    emptyMessage: 'Everyone you pay or bill ends up here. Adding an entry adds its contact too.',
    notFound: 'Try a shorter word, or add them.',
  },
  archived: {
    kind: 'archived',
    searchLabel: 'Search archived',
    count: (total) => `${total.toLocaleString('en-US')} archived`,
    emptyTitle: 'Nothing archived',
    emptyMessage: 'Clients you are done with can rest here, with their history.',
    notFound: 'Try a shorter word, or look under Everyone.',
  },
}

/**
 * The clients of the business and everybody else money moves to and from, for the owner and admins.
 */
export function ContactsScreen() {
  return (
    <ManagersOnly title={TITLE} back="/more" width="wide" loadingText={LOADING} errorText={FAILED}>
      <ContactList />
    </ManagersOnly>
  )
}

/**
 * The list. The tab and the search are in the address, so a found list can be shared and survives a reload.
 */
function ContactList() {
  const [params, setParams] = useSearchParams()
  const tab = readTab(params)
  const words = WORDS[tab]
  const search = (params.get('search') ?? '').trim()
  const [typed, setTyped] = useState(search)
  const contacts = useContactsInfinite({ kind: words.kind, order: 'display_name', search }, { keepPrevious: true })

  // While a tab loads, the rows of the tab before it are still there. They must not show under the new one.
  const [shownTab, setShownTab] = useState(tab)
  if (shownTab !== tab && !contacts.isPlaceholderData) setShownTab(tab)
  const list = shownTab === tab ? contacts.data : undefined

  /** Puts a tab and a search into the address, which is what loads the list. */
  const apply = useCallback(
    (nextTab: ContactTab, text: string) => {
      const next = text.trim()
      if (nextTab === tab && next === search) return
      setParams({ ...(nextTab !== 'clients' && { tab: nextTab }), ...(next && { search: next }) }, { replace: true })
    },
    [tab, search, setParams],
  )

  // Back and Forward change the address without typing, and the field must follow.
  const [shown, setShown] = useState(search)
  if (shown !== search) {
    setShown(search)
    if (typed.trim() !== search) setTyped(search)
  }

  // Typing searches by itself once it pauses.
  useEffect(() => {
    const timer = window.setTimeout(() => apply(tab, typed), SEARCH_PAUSE_MS)
    return () => window.clearTimeout(timer)
  }, [tab, typed, apply])

  const isEmpty = list?.items.length === 0
  // Right after a search is cleared its result is still there, and that says nothing about the whole book.
  const isEmptyBook = isEmpty && !search && !contacts.isPlaceholderData

  return (
    <Screen
      title={TITLE}
      trailing={list && list.total > 0 ? (search ? `${list.total.toLocaleString('en-US')} found` : words.count(list.total)) : undefined}
      width="wide"
      back="/more"
      hero={
        <div className="mt-4 flex flex-wrap items-center gap-2.5 empty:hidden">
          {!isEmptyBook && <SearchField value={typed} onChange={setTyped} onSubmit={() => apply(tab, typed)} placeholder={words.searchLabel} className="min-w-[200px] flex-1" />}
          {words.add && (
            <PillLink to={newContactAddress(params)} variant="main" icon={<Plus size={18} strokeWidth={3} aria-hidden="true" />} data-testid="new-contact">
              {words.add}
            </PillLink>
          )}
        </div>
      }
    >
      <WordTabs label="Which contacts" value={tab} segments={TABS} onChange={(next) => apply(next, typed)} className={tab === 'clients' && list?.items.length ? '-mb-7' : '-mb-3'} />
      {contacts.isError && !list ? (
        <ErrorState message={errorMessage(contacts.error, FAILED)} onRetry={() => void contacts.refetch()} />
      ) : !list ? (
        <LoadingState text={LOADING} />
      ) : isEmptyBook ? (
        <EmptyState icon={<ContactIcon size={22} strokeWidth={2.4} aria-hidden="true" />} title={words.emptyTitle} message={words.emptyMessage} />
      ) : isEmpty ? (
        <EmptyState icon={<Search size={22} strokeWidth={2.4} aria-hidden="true" />} title="Nobody by that name" message={words.notFound} />
      ) : (
        <>
          {tab === 'clients' ? <ClientTable clients={list.items} params={params} /> : <ContactRows contacts={list.items} params={params} marksClients={tab === 'everyone'} />}
          {contacts.hasNextPage && <LoadMore busy={contacts.isFetchingNextPage} onClick={() => void contacts.fetchNextPage()} />}
        </>
      )}
    </Screen>
  )
}

/**
 * The columns of the table of clients. An amount of nothing is quiet, so that the amounts that matter stand out. On a
 * narrow window the amount that is late stands under the name, because its column is not there.
 */
export function useClientColumns(): Record<'client' | 'projects' | 'unbilled' | 'outstanding' | 'open', Column<Contact>> {
  const cents = useCents()
  /** Draws a figure, in quiet ink when it is nothing. */
  const figure = (value: number, text: string) => <span className={value === 0 ? 'text-ink2' : undefined}>{text}</span>
  return {
    client: { id: 'client', title: 'Client', cell: (client) => <ClientCell client={client} late={client.late_cents ? `${cents(client.late_cents)} late` : ''} /> },
    projects: {
      id: 'projects',
      title: 'Active projects',
      align: 'right',
      hidesWhenNarrow: true,
      cell: ({ active_project_count: count = 0 }) => <span className="t-body">{figure(count, count.toLocaleString('en-US'))}</span>,
    },
    unbilled: { id: 'unbilled', title: 'Unbilled', align: 'right', cell: ({ unbilled_cents: unbilled = 0 }) => figure(unbilled, cents(unbilled)) },
    outstanding: {
      id: 'outstanding',
      title: 'Outstanding',
      align: 'right',
      hidesWhenNarrow: true,
      cell: ({ outstanding_cents: outstanding = 0, late_cents: late = 0 }) => (
        <>
          {figure(outstanding, cents(outstanding))}
          {late > 0 && <span className="t-meta mt-1 block text-out">{cents(late)} late</span>}
        </>
      ),
    },
    open: { id: 'open', title: 'Open', hidesTitle: true, align: 'right', width: '31px', cell: () => <ChevronRight size={15} strokeWidth={2.5} className="ml-auto text-ink2" aria-hidden="true" /> },
  }
}

/**
 * Who a client is: the picture, the name, and the person with their email. Invoices go to the email, so a client
 * without one is told.
 */
function ClientCell({ client, late }: { client: Contact; late: string }) {
  const name = contactName(client) || 'No name'
  const reach = [client.name.trim() && personName(client), client.email.trim() || 'No email yet'].filter(Boolean).join(' · ')
  return (
    <ListRow
      title={name}
      subtitle={
        <>
          <span className="block truncate">{reach}</span>
          {late && <span className="block text-out lg:hidden">{late}</span>}
        </>
      }
      leading={<Avatar name={name} url={client.avatar_url} />}
      className="!min-h-0 !py-0"
    />
  )
}

/**
 * The clients as a table, so that their figures can be compared down the page.
 */
function ClientTable({ clients, params }: { clients: Contact[]; params: URLSearchParams }) {
  const columns = useClientColumns()
  return (
    <DataTable
      label="Clients"
      columns={[columns.client, columns.projects, columns.unbilled, columns.open]}
      rows={clients}
      rowKey={(client) => client.id}
      rowLabel={(client) => contactName(client) || 'No name'}
      rowTo={(client) => contactAddress(client, params)}
    />
  )
}

/**
 * Contacts in two columns, for the tabs without figures.
 */
function ContactRows({ contacts, params, marksClients }: { contacts: Contact[]; params: URLSearchParams; marksClients: boolean }) {
  return (
    <ul className="grid grid-cols-1 md:grid-cols-2 md:gap-x-10" data-testid="contact-list">
      {contacts.map((contact) => (
        <li key={contact.id} className="border-b border-rule first:border-t-[1.5px] first:border-t-rule2 md:nth-2:border-t-[1.5px] md:nth-2:border-t-rule2">
          <ContactRow contact={contact} to={contactAddress(contact, params)} marksClient={marksClients && Boolean(contact.is_client)} />
        </li>
      ))}
    </ul>
  )
}

/**
 * One contact, which opens its page or its form. An archived one says since when.
 */
function ContactRow({ contact, to, marksClient }: { contact: Contact; to: string; marksClient: boolean }) {
  const name = contactName(contact) || 'No name'
  const archived = parseMoment(contact.archived_at)
  const lines = archived ? [contactDetail(contact).join(' · '), `Archived ${formatDate(archived)}`].filter(Boolean) : contactDetail(contact)
  return (
    <Link to={to} className={ROW_PRESS} data-testid={`contact-${contact.id}`}>
      <ListRow
        title={
          <span className="flex items-center gap-2">
            <span className="truncate">{name}</span>
            {marksClient && <LabelChip className="shrink-0">Client</LabelChip>}
          </span>
        }
        subtitle={
          lines.length > 0 &&
          lines.map((line) => (
            <span key={line} className="block truncate">
              {line}
            </span>
          ))
        }
        leading={<Avatar name={name} url={contact.avatar_url} />}
        trailing={<ChevronRight size={15} strokeWidth={2.5} className="shrink-0 text-ink2" aria-hidden="true" />}
      />
    </Link>
  )
}
