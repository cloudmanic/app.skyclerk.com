//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useContext, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { createCategory, listCategories, useCategories } from '../../api/categories'
import { contactName } from '../../api/contacts'
import { useRefresh } from '../../api/core'
import { createLabel, listLabels, useLabels } from '../../api/labels'
import { createLedger, updateLedger } from '../../api/ledger'
import type { Category, Contact, Label, LedgerEntry } from '../../api/types'
import type { EntryType } from '../../app/shell-context'
import { Pill, WordTabs, type Segment } from '../../design/buttons'
import { DateField, FigureField, NoteField, PickerRow } from '../../design/fields'
import { RuledStack } from '../../design/groups'
import { Avatar, LabelChip } from '../../design/marks'
import { useOverlay } from '../../design/overlays'
import { Screen, Sheet } from '../../design/screen'
import { FormError } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { currencySymbol, MoneyFormatContext } from '../../lib/money'
import { ContactPicker } from './ContactPicker'
import { draftFromEntry, draftInput, draftProblems, firstProblem, hasChanges, newDraft, readProblems, withType, type EntryDraft, type Problems } from './draft'
import { FilesField } from './FilesField'
import { contactPerson } from './months'
import { NewContactForm } from './NewContactForm'
import { failedItems, isSending, storedFiles } from './uploads'
import { useUploads } from './useUploads'

/** The width from which an entry stands beside the list, so a new one can be shown at once. */
const WIDE = '(min-width: 900px)'

const KINDS: Array<Segment<EntryType>> = [
  { value: 'income', label: 'Money in' },
  { value: 'expense', label: 'Money out' },
]

/** Which part of the sheet is showing: the entry, the list of contacts, or the form for a new contact. */
type Step = { at: 'form' } | { at: 'contacts' } | { at: 'new-contact'; startName: string }

interface EntryFormProps {
  /** The type of a new entry. An entry being edited brings its own. */
  type: EntryType
  /** The entry being edited, read fresh from the server, or nothing for a new entry. */
  entry?: LedgerEntry
  /** Closes the sheet without asking. */
  onClose: () => void
}

/**
 * The editor of one entry, in a sheet: how much, who, what for, when, the labels, a note and the receipts.
 * Picking a contact happens inside the same sheet, so the half-filled entry is never out of reach.
 */
export function EntryForm({ type, entry, onClose }: EntryFormProps) {
  const format = useContext(MoneyFormatContext)
  const overlay = useOverlay()
  const refresh = useRefresh()
  const navigate = useNavigate()
  const location = useLocation()
  const [initial] = useState<EntryDraft>(() => (entry ? draftFromEntry(entry, format.locale) : newDraft(type)))
  const [draft, setDraft] = useState(initial)
  const [step, setStep] = useState<Step>({ at: 'form' })
  const [problems, setProblems] = useState<Problems>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const sending = useRef(false)
  const fields = useRef<HTMLDivElement>(null)
  const uploads = useUploads(entry?.files ?? [])
  const categories = useCategories(draft.type)
  const labels = useLabels()

  const isIncome = draft.type === 'income'
  const files = storedFiles(uploads.items)
  const isDirty =
    uploads.items.some((item) => item.status !== 'saved') ||
    hasChanges(
      draft,
      files.map((file) => file.id),
      initial,
      (entry?.files ?? []).map((file) => file.id),
    )

  /** Changes part of the form and takes away the message of a field that was just filled in. */
  function change(patch: Partial<EntryDraft>, solved?: keyof Problems) {
    setDraft((now) => ({ ...now, ...patch }))
    if (solved && problems[solved]) setProblems((now) => ({ ...now, [solved]: undefined }))
  }

  /** Goes back a step, or closes the sheet, asking first when something typed would be lost. */
  async function leave() {
    if (saving) return
    if (step.at === 'new-contact') return setStep({ at: 'contacts' })
    if (step.at === 'contacts') return setStep({ at: 'form' })
    if (isDirty) {
      const sure = await overlay.confirm({ title: 'Leave without saving?', message: 'What you filled in will be lost.', cancel: 'Keep editing', confirm: 'Leave', danger: true })
      if (!sure) return
    }
    onClose()
  }

  /** Lets the user pick the category from those of the entry's kind, or add one. */
  async function pickCategory() {
    let options: Category[]
    try {
      options = categories.data ?? (await overlay.busy('Loading the categories…', listCategories(draft.type)))
    } catch (error) {
      return void overlay.message({ title: 'The categories did not load', message: errorMessage(error) })
    }
    const added = new Map<number, Category>()
    const picked = await overlay.pickOne<number>({
      title: isIncome ? 'Income category' : 'Expense category',
      options: options.map((category) => ({ value: category.id, label: category.name })),
      selected: draft.category?.id ?? null,
      addNoun: 'category',
      onAdd: async (name) => {
        const category = await createCategory({ name, type: draft.type })
        added.set(category.id, category)
        void refresh('categories')
        return { value: category.id, label: category.name }
      },
    })
    const category = picked === undefined ? undefined : (added.get(picked) ?? options.find((option) => option.id === picked))
    if (category) change({ category }, 'category')
  }

  /** Lets the user tick the labels of the entry, or add one. */
  async function pickLabels() {
    let options: Label[]
    try {
      options = labels.data ?? (await overlay.busy('Loading the labels…', listLabels()))
    } catch (error) {
      return void overlay.message({ title: 'The labels did not load', message: errorMessage(error) })
    }
    // A label the entry carries stays on offer even if the list does not have it.
    const known = new Map<number, Label>([...draft.labels, ...options].map((label) => [label.id, label]))
    const picked = await overlay.pickMany<number>({
      title: 'Labels',
      options: [...known.values()].sort((a, b) => a.name.localeCompare(b.name)).map((label) => ({ value: label.id, label: label.name })),
      selected: draft.labels.map((label) => label.id),
      addNoun: 'label',
      onAdd: async (name) => {
        const label = await createLabel(name)
        known.set(label.id, label)
        void refresh('labels')
        return { value: label.id, label: label.name }
      },
    })
    if (picked) change({ labels: picked.flatMap((id) => known.get(id) ?? []) })
  }

  /** Checks the form, saves the entry, and closes the sheet. */
  async function save() {
    if (sending.current) return
    if (isSending(uploads.items)) return setFormError('A file is still uploading. Save once it is done.')
    const input = draftInput(draft, { locale: format.locale, files, entry })
    const found = draftProblems(input)
    setProblems(found)
    setFormError(null)
    if (firstProblem(found)) {
      // The amount is always in view; a message further down may not be.
      window.requestAnimationFrame(() => fields.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' }))
      return
    }
    sending.current = true
    const failed = failedItems(uploads.items).length
    if (failed > 0) {
      const sure = await overlay.confirm({
        title: failed === 1 ? 'Save without it?' : 'Save without them?',
        message: failed === 1 ? 'One file could not be added.' : `${failed} files could not be added.`,
        cancel: 'Go back',
        confirm: 'Save anyway',
      })
      if (!sure) {
        sending.current = false
        return
      }
    }
    setSaving(true)
    try {
      const saved = entry ? await updateLedger(entry.id, input) : await createLedger(input)
      onClose()
      overlay.toast('Saved')
      // Where the entry fits beside the list, a new one is shown at once. On a phone the list is what the user comes back to.
      if (!entry && window.matchMedia(WIDE).matches) void navigate({ pathname: `/ledger/${saved.id}`, search: location.pathname.startsWith('/ledger') ? location.search : '' })
      await refresh()
    } catch (error) {
      const { fields: refused, rest } = readProblems(error)
      setProblems(refused)
      setFormError(rest)
      sending.current = false
      setSaving(false)
    }
  }

  /** Takes the picked or added contact and goes back to the entry. */
  function takeContact(contact: Contact) {
    change({ contact }, 'contact')
    setStep({ at: 'form' })
  }

  const contact = draft.contact
  const name = contactName(contact)
  const person = contactPerson(contact)

  return (
    <Sheet label={entry ? 'Edit entry' : isIncome ? 'Add income' : 'Add expense'} onClose={() => void leave()}>
      {step.at === 'contacts' ? (
        <ContactPicker type={draft.type} selectedId={contact?.id ?? null} onPick={takeContact} onAddNew={(startName) => setStep({ at: 'new-contact', startName })} />
      ) : step.at === 'new-contact' ? (
        <NewContactForm
          startName={step.startName}
          onAdded={(added) => {
            void refresh('contacts')
            takeContact(added)
          }}
        />
      ) : (
        <Screen
          title={entry ? 'Edit entry' : 'New entry'}
          headline={isIncome ? 'You earned' : 'You spent'}
          trailing={entry ? 'Edit entry' : 'New entry'}
          hero={
            <div className="mt-1 flex flex-col gap-1">
              <FigureField value={draft.amountText} onChange={(amountText) => change({ amountText }, 'amount')} symbol={currencySymbol(format)} flow={isIncome ? 'in' : 'out'} problem={problems.amount} autoFocus={!entry} />
              <WordTabs look="loop" label="Which way the money went" value={draft.type} segments={KINDS} onChange={(next) => setDraft((now) => withType(now, next))} />
            </div>
          }
          bottom={
            <Pill variant="main" size="big" busy={saving} onClick={() => void save()} data-testid="entry-save">
              {entry ? 'Save changes' : isIncome ? 'Save income' : 'Save expense'}
            </Pill>
          }
        >
          <div ref={fields} className="flex flex-col gap-[26px]">
            <RuledStack>
              <PickerRow
                label="Contact"
                value={
                  contact ? (
                    <span className="block">
                      <span className="block truncate">{name}</span>
                      {person && <span className="t-meta block truncate text-ink2">{person}</span>}
                    </span>
                  ) : undefined
                }
                leading={contact ? <Avatar name={name} url={contact.avatar_url} size="small" /> : undefined}
                placeholder={isIncome ? 'Who paid you?' : 'Who got paid?'}
                problem={problems.contact}
                onClick={() => setStep({ at: 'contacts' })}
              />
              <PickerRow label="Category" value={draft.category?.name} placeholder="What was it for?" problem={problems.category} onClick={() => void pickCategory()} />
              <DateField value={draft.day} onChange={(day) => change({ day }, 'date')} problem={problems.date} />
              <PickerRow
                label="Labels"
                value={
                  draft.labels.length > 0 ? (
                    <span className="flex flex-wrap gap-x-2 gap-y-1.5 py-2 whitespace-normal">
                      {draft.labels.map((label) => (
                        <LabelChip key={label.id}>{label.name}</LabelChip>
                      ))}
                    </span>
                  ) : undefined
                }
                placeholder="Add labels"
                onClick={() => void pickLabels()}
              />
              <NoteField value={draft.note} onChange={(note) => change({ note })} placeholder="Anything worth remembering" maxLength={5000} />
            </RuledStack>
            <FilesField uploads={uploads} ledgerId={entry?.id} />
            <FormError>{formError}</FormError>
          </div>
        </Screen>
      )}
    </Sheet>
  )
}
