//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useEffect, useRef, useState } from 'react'
import { useLocation, useMatch, useNavigate, useParams } from 'react-router'
import { contactName } from '../../api/contacts'
import { useRefresh } from '../../api/core'
import { deleteLedger, useLedgerEntry } from '../../api/ledger'
import type { LedgerEntry } from '../../api/types'
import { useShell } from '../../app/shell-context'
import { Pill, PillLink } from '../../design/buttons'
import { RuledStack, Slip } from '../../design/groups'
import { Avatar, Figure, LabelChip } from '../../design/marks'
import { useOverlay } from '../../design/overlays'
import { InfoRow } from '../../design/rows'
import { Screen } from '../../design/screen'
import { EmptyState, ErrorState, LoadingState } from '../../design/states'
import { ApiError, errorMessage } from '../../lib/api'
import { formatDayLong } from '../../lib/dates'
import { useMoney } from '../../lib/money'
import { figureSize } from '../dashboard/figureSize'
import { EntryFiles } from './EntryFiles'
import { EntryHistory } from './EntryHistory'
import { EntryPlace } from './EntryPlace'
import { contactPerson, entryDay, entrySentence } from './months'

const FACT_LINK = 'text-left underline decoration-rule2/40 decoration-[1.5px] underline-offset-4 hover:opacity-70 active:opacity-55'

/**
 * Says whether an error means the entry does not exist. The server answers that with a plain refusal.
 */
function isMissing(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || (error.status === 400 && /not found/i.test(error.message)))
}

/**
 * The top of an entry: who it is with, how much on the highlighter, and which way and when the money went.
 * The amount keeps the sign and the colour it has in the ledger: green and plus for income, red and minus
 * for an expense.
 */
function EntryHero({ entry }: { entry: LedgerEntry }) {
  const money = useMoney()
  const name = contactName(entry.contact) || 'No name'
  const person = contactPerson(entry.contact)
  const amount = money(entry.amount, { sign: 'both' })
  return (
    <div className="@container flex flex-col items-start gap-3.5 pt-1.5">
      <div className="flex max-w-full items-center gap-4">
        <Avatar name={name} url={entry.contact?.avatar_url} size="large" />
        <div className="min-w-0">
          <p className="t-headline line-clamp-2 text-ink" data-testid="entry-contact">
            {name}
          </p>
          {person && <p className="t-label mt-1 truncate text-ink2">{person}</p>}
        </div>
      </div>
      <span data-testid="entry-amount" data-flow={entry.amount < 0 ? 'out' : 'in'}>
        <Figure text={amount} flow={entry.amount < 0 ? 'out' : 'in'} size={figureSize(amount, 64, 32)} />
      </span>
      <p className="t-verb text-ink" data-testid="entry-sentence">
        {entrySentence(entry)}
      </p>
    </div>
  )
}

/**
 * The facts of an entry. The category and the labels lead to every entry that shares them, after a
 * question, because leaving the entry by a tap on a word would come as a surprise.
 */
function EntryFacts({ entry }: { entry: LedgerEntry }) {
  const overlay = useOverlay()
  const navigate = useNavigate()

  /** Asks, then shows the ledger narrowed to one category or label. */
  async function showAll(what: 'category' | 'label', query: string) {
    const sure = await overlay.confirm({ title: what === 'category' ? 'Show every entry in this category?' : 'Show every entry with this label?', cancel: 'Stay here', confirm: 'Show all' })
    if (sure) void navigate(`/ledger?${query}`)
  }

  return (
    <dl className="w-full">
      <RuledStack>
        <InfoRow label="Category">
          {entry.category?.name ? (
            <button type="button" className={FACT_LINK} onClick={() => void showAll('category', `category=${entry.category.id}`)} data-testid="entry-category">
              {entry.category.name}
            </button>
          ) : undefined}
        </InfoRow>
        <InfoRow label={entry.labels.length === 1 ? 'Label' : 'Labels'}>
          {entry.labels.length > 0 ? (
            <span className="flex flex-wrap gap-x-2 gap-y-1.5">
              {entry.labels.map((label) => (
                <button key={label.id} type="button" className="hover:opacity-70 active:opacity-55" aria-label={`Label ${label.name}`} onClick={() => void showAll('label', `labels=${label.id}`)}>
                  <LabelChip>{label.name}</LabelChip>
                </button>
              ))}
            </span>
          ) : undefined}
        </InfoRow>
        <InfoRow label="Date">{formatDayLong(entryDay(entry))}</InfoRow>
      </RuledStack>
    </dl>
  )
}

/**
 * One entry of the ledger: its amount, its facts, its note, its files, where it was added and what has
 * happened to it, with the keys to edit and delete it. The address `/ledger/{id}/edit` opens the editor at once.
 */
export function EntryScreen() {
  const params = useParams()
  const id = /^\d+$/.test(params.id ?? '') && Number(params.id) > 0 ? Number(params.id) : null
  const wantsEdit = useMatch('/ledger/:id/edit') !== null
  const { search } = useLocation()
  const navigate = useNavigate()
  const shell = useShell()
  const overlay = useOverlay()
  const refresh = useRefresh()
  const query = useLedgerEntry(id)
  const [deleting, setDeleting] = useState(false)
  const [deleted, setDeleted] = useState(false)
  const back = { pathname: '/ledger', search }

  // The edit address is a way in, not a place: it opens the editor above the entry and becomes the entry's own address.
  const editHandled = useRef(false)
  useEffect(() => {
    if (!wantsEdit || id === null || editHandled.current) return
    editHandled.current = true
    shell.editEntry(id)
    void navigate({ pathname: `/ledger/${id}`, search }, { replace: true })
  }, [wantsEdit, id, shell, navigate, search])

  /** Asks first, deletes the entry, and goes back to the list. */
  async function remove() {
    if (id === null || deleting) return
    const sure = await overlay.confirm({ title: 'Delete this entry?', message: 'Are you sure you want to delete this ledger entry?', confirm: 'Delete', danger: true })
    if (!sure) return
    setDeleting(true)
    try {
      await overlay.busy('Deleting…', deleteLedger(id))
    } catch (error) {
      setDeleting(false)
      void overlay.message({ title: 'The entry was not deleted', message: errorMessage(error) })
      return
    }
    setDeleted(true)
    overlay.toast('Entry deleted.')
    void navigate(back, { replace: true })
    await refresh()
  }

  // Nothing of a deleted entry is drawn while the list comes back.
  if (deleted) return null

  const entry = query.data
  if (!entry) {
    const missing = id === null || isMissing(query.error)
    return (
      <Screen title="Entry" hidesHeadline back={back}>
        {missing ? (
          <EmptyState title="This entry is gone" message="It was deleted, or it belongs to another business.">
            <PillLink to={back} data-testid="entry-gone-back">
              Back to the ledger
            </PillLink>
          </EmptyState>
        ) : query.isError ? (
          <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
        ) : (
          <LoadingState text="Loading the entry…" />
        )}
      </Screen>
    )
  }

  return (
    <Screen
      title={entry.amount < 0 ? 'Money out' : 'Money in'}
      hidesHeadline
      back={back}
      hero={<EntryHero entry={entry} />}
      bottom={
        <>
          <Pill variant="main" size="big" fills={false} className="flex-1" onClick={() => shell.editEntry(entry.id)} data-testid="entry-edit">
            Edit
          </Pill>
          <Pill variant="danger" size="big" fills={false} busy={deleting} onClick={() => void remove()} data-testid="entry-delete">
            Delete
          </Pill>
        </>
      }
    >
      <div className="@container">
        <div className="grid grid-cols-1 gap-x-10 gap-y-[26px] @[640px]:grid-cols-2 @[640px]:items-start">
          <div className="flex min-w-0 flex-col gap-[26px]">
            <EntryFacts entry={entry} />
            {entry.note.trim() && (
              <Slip label="Note">
                <p className="t-slip whitespace-pre-wrap break-words" data-testid="entry-note">
                  {entry.note.trim()}
                </p>
              </Slip>
            )}
            <EntryFiles ledgerId={entry.id} files={entry.files} />
            <EntryPlace lat={entry.lat} lon={entry.lon} />
          </div>
          <EntryHistory ledgerId={entry.id} />
        </div>
      </div>
    </Screen>
  )
}
