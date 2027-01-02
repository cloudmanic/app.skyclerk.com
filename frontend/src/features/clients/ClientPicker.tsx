//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useEffect, useRef, useState } from 'react'
import { contactName, useContactsInfinite } from '../../api/contacts'
import type { Contact } from '../../api/types'
import { LoadMore, Pill } from '../../design/buttons'
import { CheckMark, SearchField } from '../../design/fields'
import { RowGroup } from '../../design/groups'
import { Avatar } from '../../design/marks'
import { ListRow, ROW_PRESS } from '../../design/rows'
import { Screen } from '../../design/screen'
import { EmptyState, ErrorState, FormError, LoadingState } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { fullName } from '../../lib/text'

/** How long the search waits after the last key before it asks the server, in milliseconds. */
export const CLIENT_SEARCH_DELAY = 300

interface ClientPickerProps {
  /** The client that is chosen now, which is marked in the list. */
  selectedId: number | null
  /** Also offers the contacts that are not clients, once something is typed. */
  others?: boolean
  headline?: string
  onPick: (client: Contact) => void
  /** Adds a client with the name that was typed. What it throws is shown here. Without it nothing can be added. */
  onAddNew?: (name: string) => Promise<void>
}

/**
 * The list that a client is picked from, or made. Archived clients are not in it, because no new work starts for them.
 * It is drawn as a screen, so put it in a `Sheet`.
 */
export function ClientPicker({ selectedId, others = false, headline = 'Who is it for?', onPick, onAddNew }: ClientPickerProps) {
  const [text, setText] = useState('')
  const [search, setSearch] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  // A second press can come before the button is drawn as busy, and would add the client twice.
  const isAdding = useRef(false)
  const typed = text.trim()

  // The server is asked after a pause in the typing, not once for every letter.
  useEffect(() => {
    if (typed === search) return
    const timer = window.setTimeout(() => setSearch(typed), CLIENT_SEARCH_DELAY)
    return () => window.clearTimeout(timer)
  }, [typed, search])

  const clients = useContactsInfinite({ kind: 'clients', order: 'display_name', search }, { keepPrevious: true })
  const asksOthers = others && search !== ''
  const everybody = useContactsInfinite({ kind: 'all', order: 'display_name', search }, { keepPrevious: true, enabled: asksOthers })
  const found = clients.data?.items ?? []
  const rest = asksOthers ? (everybody.data?.items ?? []).filter((contact) => !contact.is_client) : []
  const isSearching = typed !== search || clients.isPlaceholderData || (asksOthers && (everybody.isPending || everybody.isPlaceholderData))
  const failed = !clients.data ? clients : asksOthers && !everybody.data && everybody.isError ? everybody : null

  /** Adds what was typed, once, and says here why it could not be. */
  async function add() {
    if (!onAddNew || isAdding.current) return
    isAdding.current = true
    setBusy(true)
    setProblem('')
    try {
      await onAddNew(typed)
    } catch (error) {
      setProblem(errorMessage(error))
    } finally {
      isAdding.current = false
      setBusy(false)
    }
  }

  /** Draws one of the two lists. */
  function rows(contacts: Contact[], title?: string) {
    return (
      <RowGroup title={title}>
        {contacts.map((contact) => {
          const name = contactName(contact) || 'No name'
          const person = contact.name ? fullName(contact.first_name, contact.last_name) : ''
          const isOn = contact.id === selectedId
          return (
            <button key={contact.id} type="button" role="radio" aria-checked={isOn} disabled={busy} className={ROW_PRESS} onClick={() => onPick(contact)} data-testid={`client-${contact.id}`}>
              <ListRow leading={<Avatar name={name} url={contact.avatar_url} />} title={name} subtitle={person || contact.email || undefined} trailing={<CheckMark on={isOn} round />} />
            </button>
          )
        })}
      </RowGroup>
    )
  }

  const canAdd = onAddNew !== undefined && typed !== ''
  return (
    <Screen
      title="Client"
      headline={headline}
      hero={
        <SearchField
          value={text}
          onChange={(next) => {
            setText(next)
            setProblem('')
          }}
          placeholder={onAddNew ? 'Search, or type a new name' : 'Search clients'}
          label="Search clients"
          autoFocus
          className="mt-4"
        />
      }
      bottom={
        canAdd && (
          <div className="flex w-full flex-col gap-2.5">
            <FormError>{problem}</FormError>
            <Pill variant="main" size="big" fills busy={busy} onClick={() => void add()} data-testid="client-add-new">
              <span className="min-w-0 truncate">{`Add "${typed}"`}</span>
            </Pill>
          </div>
        )
      }
    >
      {clients.isPending ? (
        <LoadingState text="Loading your clients…" />
      ) : failed ? (
        <ErrorState message={errorMessage(failed.error)} onRetry={() => void failed.refetch()} />
      ) : found.length + rest.length === 0 && isSearching ? (
        <LoadingState text="Searching…" />
      ) : found.length + rest.length === 0 && !(asksOthers && everybody.hasNextPage) ? (
        search ? (
          <EmptyState title="Nobody by that name" message={onAddNew ? 'Check the spelling, or add them below.' : 'Check the spelling.'} />
        ) : (
          <EmptyState title="No clients yet" message={onAddNew ? 'Type a name to add the first one.' : 'The ones you add are listed here.'} />
        )
      ) : (
        <div role="radiogroup" aria-label="Client" aria-busy={isSearching} className="flex flex-col gap-3">
          {found.length > 0 && rows(found)}
          {clients.hasNextPage && <LoadMore busy={clients.isFetchingNextPage} onClick={() => void clients.fetchNextPage()} />}
          {rest.length > 0 && rows(rest, 'Other contacts')}
          {asksOthers && everybody.hasNextPage && <LoadMore busy={everybody.isFetchingNextPage} onClick={() => void everybody.fetchNextPage()} />}
        </div>
      )}
    </Screen>
  )
}
