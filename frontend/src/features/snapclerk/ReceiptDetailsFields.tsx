//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { createCategory, useCategories } from '../../api/categories'
import { useRefresh } from '../../api/core'
import { createLabel, useLabels } from '../../api/labels'
import { NoteField, PickerRow, TextField } from '../../design/fields'
import { RuledStack } from '../../design/groups'
import { useOverlay } from '../../design/overlays'
import { errorMessage } from '../../lib/api'

/** What the sender may say about the receipts in the sheet. Nothing here is needed. */
export interface ReceiptDetails {
  contact: string
  /** The category's name, or empty to let the reader pick one. */
  category: string
  /** Label names. */
  labels: string[]
  note: string
}

/** Details with nothing filled in. */
export const NO_DETAILS: ReceiptDetails = { contact: '', category: '', labels: [], note: '' }

/** A list from the server that may still be on its way. */
interface Loadable<Item> {
  data?: Item[]
  refetch: () => Promise<{ data?: Item[]; isError: boolean; error: unknown }>
}

interface ReceiptDetailsFieldsProps {
  value: ReceiptDetails
  onChange: (value: ReceiptDetails) => void
}

/**
 * The optional details of a receipt: who was paid, the category, the labels and a note. The server keeps
 * them as plain words for whoever reads the receipt, so a category or label picked here is sent by name.
 */
export function ReceiptDetailsFields({ value, onChange }: ReceiptDetailsFieldsProps) {
  const overlay = useOverlay()
  const refresh = useRefresh()
  // A receipt is never income, so only the expense categories are offered.
  const categories = useCategories('expense')
  const labels = useLabels()

  /** Returns a list for a picker, waiting for it under the loading card when it has not arrived yet. */
  async function ready<Item>(list: Loadable<Item>, text: string): Promise<Item[] | null> {
    if (list.data) return list.data
    const result = await overlay.busy(text, list.refetch())
    if (!result.isError && result.data) return result.data
    await overlay.message({ title: 'Oops!', message: errorMessage(result.error) })
    return null
  }

  /** Opens the list of expense categories. Typing a new name adds it. */
  async function pickCategory() {
    const known = await ready(categories, 'Getting your categories…')
    if (!known) return
    const none = value.category ? [{ value: '', label: 'No category' }] : []
    const picked = await overlay.pickOne({
      title: 'Category',
      options: [...none, ...known.map((category) => ({ value: category.name, label: category.name }))],
      selected: value.category || null,
      addNoun: 'category',
      onAdd: async (name) => {
        const category = await createCategory({ name, type: 'expense' })
        void refresh('categories')
        return { value: category.name, label: category.name }
      },
    })
    if (picked !== undefined) onChange({ ...value, category: picked })
  }

  /** Opens the list of labels. Typing a new name adds it. */
  async function pickLabels() {
    const known = await ready(labels, 'Getting your labels…')
    if (!known) return
    const picked = await overlay.pickMany({
      title: 'Labels',
      options: known.map((label) => ({ value: label.name, label: label.name })),
      selected: value.labels,
      addNoun: 'label',
      onAdd: async (name) => {
        const label = await createLabel(name)
        void refresh('labels')
        return { value: label.name, label: label.name }
      },
    })
    if (picked) onChange({ ...value, labels: picked })
  }

  return (
    <RuledStack>
      <TextField label="Paid to" value={value.contact} onChange={(contact) => onChange({ ...value, contact })} placeholder="Let us read it" maxLength={200} data-testid="receipt-contact" />
      <PickerRow label="Category" value={value.category} placeholder="Let us pick one" onClick={() => void pickCategory()} />
      <PickerRow label="Labels" value={value.labels.join(', ')} placeholder="None" onClick={() => void pickLabels()} />
      <NoteField value={value.note} onChange={(note) => onChange({ ...value, note })} placeholder="What was it for?" maxLength={2000} />
    </RuledStack>
  )
}
