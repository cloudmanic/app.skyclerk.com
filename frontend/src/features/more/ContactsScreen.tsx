//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useCallback, useEffect, useState } from 'react'
import { ChevronRight, Contact as ContactIcon, Plus, Search } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { contactName, useContactsInfinite } from '../../api/contacts'
import type { Contact } from '../../api/types'
import { LoadMore, PillLink } from '../../design/buttons'
import { SearchField } from '../../design/fields'
import { Avatar } from '../../design/marks'
import { ListRow, ROW_PRESS } from '../../design/rows'
import { Screen } from '../../design/screen'
import { EmptyState, ErrorState, LoadingState } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { plural } from '../../lib/text'
import { contactDetail } from './contactForm'

/** How long typing must pause before the server is asked, so a name is not searched letter by letter. */
export const SEARCH_PAUSE_MS = 300

/**
 * The people and companies money moves to and from. The search is in the address, so a found list can
 * be shared and survives a reload.
 */
export function ContactsScreen() {
  const [params, setParams] = useSearchParams()
  const search = (params.get('search') ?? '').trim()
  const [typed, setTyped] = useState(search)
  const contacts = useContactsInfinite({ search }, { keepPrevious: true })

  /** Puts a search into the address, which is what loads the list. */
  const apply = useCallback(
    (text: string) => {
      const next = text.trim()
      if (next !== search) setParams(next ? { search: next } : {}, { replace: true })
    },
    [search, setParams],
  )

  // Back and Forward change the address without typing, and the field must follow.
  const [shown, setShown] = useState(search)
  if (shown !== search) {
    setShown(search)
    if (typed.trim() !== search) setTyped(search)
  }

  // Typing searches by itself once it pauses.
  useEffect(() => {
    const timer = window.setTimeout(() => apply(typed), SEARCH_PAUSE_MS)
    return () => window.clearTimeout(timer)
  }, [typed, apply])

  const list = contacts.data
  const isEmptyBook = Boolean(list) && list?.total === 0 && list.items.length === 0 && !search

  return (
    <Screen
      title="Contacts"
      trailing={list && list.total > 0 ? (search ? `${list.total.toLocaleString('en-US')} found` : plural(list.total, 'contact')) : undefined}
      width="wide"
      back="/more"
      hero={!isEmptyBook && <SearchField value={typed} onChange={setTyped} onSubmit={() => apply(typed)} placeholder="Search contacts" className="mt-4 md:max-w-[420px]" />}
      bottom={
        <PillLink to="/settings/contacts/new" variant="main" size="big" icon={<Plus size={20} strokeWidth={3} aria-hidden="true" />} data-testid="new-contact">
          New contact
        </PillLink>
      }
    >
      {contacts.isError && !list ? (
        <ErrorState message={errorMessage(contacts.error, 'We could not load your contacts. Please try again.')} onRetry={() => void contacts.refetch()} />
      ) : !list ? (
        <LoadingState text="Loading your contacts…" />
      ) : isEmptyBook ? (
        <EmptyState icon={<ContactIcon size={22} strokeWidth={2.4} aria-hidden="true" />} title="No contacts yet" message="Everyone you pay or bill ends up here. Adding an entry adds its contact too." />
      ) : list.items.length === 0 ? (
        <EmptyState icon={<Search size={22} strokeWidth={2.4} aria-hidden="true" />} title="Nobody by that name" message="Try a shorter word, or add them." />
      ) : (
        <>
          <ul className="grid grid-cols-1 md:grid-cols-2 md:gap-x-10" data-testid="contact-list">
            {list.items.map((contact) => (
              <li key={contact.id} className="border-b border-rule first:border-t-[1.5px] first:border-t-rule2 md:nth-2:border-t-[1.5px] md:nth-2:border-t-rule2">
                <ContactRow contact={contact} />
              </li>
            ))}
          </ul>
          {contacts.hasNextPage && <LoadMore busy={contacts.isFetchingNextPage} onClick={() => void contacts.fetchNextPage()} />}
        </>
      )}
    </Screen>
  )
}

/**
 * One contact, which opens its editor.
 */
function ContactRow({ contact }: { contact: Contact }) {
  const name = contactName(contact) || 'No name'
  const lines = contactDetail(contact)
  return (
    <Link to={`/settings/contacts/${contact.id}`} className={ROW_PRESS} data-testid={`contact-${contact.id}`}>
      <ListRow
        title={name}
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
