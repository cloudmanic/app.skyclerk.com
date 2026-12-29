//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useEffect, useState } from 'react'
import { contactName, useContactsInfinite } from '../../api/contacts'
import type { Contact } from '../../api/types'
import type { EntryType } from '../../app/shell-context'
import { LoadMore, Pill } from '../../design/buttons'
import { CheckMark, SearchField } from '../../design/fields'
import { RowGroup } from '../../design/groups'
import { Avatar } from '../../design/marks'
import { ListRow, ROW_PRESS } from '../../design/rows'
import { Screen } from '../../design/screen'
import { EmptyState, ErrorState, LoadingState } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { contactPerson } from './months'

/** How long the search waits after the last key before it asks the server, in milliseconds. */
export const CONTACT_SEARCH_DELAY = 300

interface ContactPickerProps {
  /** Which way the money goes, which words the question. */
  type: EntryType
  /** The contact the entry has now, which is marked in the list. */
  selectedId: number | null
  onPick: (contact: Contact) => void
  /** Opens the form for a new contact, with what was typed in the search as a start. */
  onAddNew: (typed: string) => void
}

/**
 * The list an entry's contact is picked from. The server does the searching, because a business can have
 * more contacts than is sensible to load; before anything is typed the first of them are shown. It is a
 * step of the editor's own sheet, so it is drawn as a screen and not as a sheet of its own.
 */
export function ContactPicker({ type, selectedId, onPick, onAddNew }: ContactPickerProps) {
  const [text, setText] = useState('')
  const [search, setSearch] = useState('')
  const typed = text.trim()

  // The server is asked after a pause in the typing, not once for every letter.
  useEffect(() => {
    if (typed === search) return
    const timer = window.setTimeout(() => setSearch(typed), CONTACT_SEARCH_DELAY)
    return () => window.clearTimeout(timer)
  }, [typed, search])

  const list = useContactsInfinite({ search }, { keepPrevious: true })
  const contacts = list.data?.items ?? []
  const isSearching = typed !== search || list.isPlaceholderData

  return (
    <Screen
      title="Contact"
      headline={type === 'income' ? 'Who paid you?' : 'Who got paid?'}
      hero={<SearchField value={text} onChange={setText} placeholder="Search contacts" autoFocus className="mt-4" />}
      bottom={
        <Pill variant="main" size="big" onClick={() => onAddNew(typed)} data-testid="contact-add-new">
          Add new contact
        </Pill>
      }
    >
      {list.isPending ? (
        <LoadingState text="Loading your contacts…" />
      ) : !list.data ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
      ) : contacts.length === 0 && isSearching ? (
        <LoadingState text="Searching…" />
      ) : contacts.length === 0 ? (
        search ? (
          <EmptyState title="Nobody by that name" message="Check the spelling, or add a new contact." />
        ) : (
          <EmptyState title="No contacts yet" message="Add the first one and it stays on this list." />
        )
      ) : (
        <div className="flex flex-col gap-3" aria-busy={isSearching}>
          <RowGroup>
            {contacts.map((contact) => {
              const name = contactName(contact) || 'No name'
              const on = contact.id === selectedId
              return (
                <button key={contact.id} type="button" role="radio" aria-checked={on} className={ROW_PRESS} onClick={() => onPick(contact)} data-testid={`contact-${contact.id}`}>
                  <ListRow leading={<Avatar name={name} url={contact.avatar_url} />} title={name} subtitle={contactPerson(contact) || contact.email || undefined} trailing={<CheckMark on={on} round />} />
                </button>
              )
            })}
          </RowGroup>
          {list.hasNextPage && <LoadMore busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} />}
        </div>
      )}
    </Screen>
  )
}
