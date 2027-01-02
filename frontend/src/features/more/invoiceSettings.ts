//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import type { DefaultTerms, InvoiceSettings, InvoiceSettingsInput } from '../../api/invoice-settings'
import { writePercent } from '../../design/numbers'
import type { SelectOption } from '../../design/select'
import { formatCents, hasCents, roundTo, type MoneyFormat } from '../../lib/money'
import { PERCENT_DECIMALS } from '../invoices/TaxField'

/** The highest number that can be set for the next invoice. */
export const MAX_NEXT_NUMBER = 999_999_999

/** The category that payments go to when none is chosen. Its id is 0, because a business need not have it yet. */
export const SALES = { id: 0, name: 'Sales' }

export const TERMS: SelectOption<DefaultTerms>[] = [
  { value: 'upon_receipt', label: 'Due on receipt' },
  { value: 'net_7', label: 'Net 7' },
  { value: 'net_15', label: 'Net 15' },
  { value: 'net_30', label: 'Net 30' },
  { value: 'net_45', label: 'Net 45' },
  { value: 'net_60', label: 'Net 60' },
]

/** Colors that can be read as small text on white paper. */
export const ACCENT_COLORS = [
  { value: '#2e6ea5', name: 'Blue' },
  { value: '#272f32', name: 'Slate' },
  { value: '#1f7a6d', name: 'Teal' },
  { value: '#527830', name: 'Green' },
  { value: '#a85a12', name: 'Amber' },
  { value: '#b3261e', name: 'Red' },
]

/** The settings in the order they are read on the screen. */
export const FIELDS: Array<keyof InvoiceSettingsInput> = [
  'number_prefix',
  'next_number',
  'number_padding',
  'default_terms',
  'default_discount_percent',
  'default_tax_name',
  'default_tax_percent',
  'default_tax2_name',
  'default_tax2_percent',
  'tax2_compound',
  'accent_color',
  'page_size',
  'default_subject',
  'default_notes',
  'income_category_id',
]

type NumberName = 'next_number' | 'default_discount_percent' | 'default_tax_percent' | 'default_tax2_percent'

/** The settings while they are edited. A number is null while its box is blank or cannot be read. */
export type SettingsDraft = Omit<InvoiceSettingsInput, NumberName | 'income_category_id'> & Record<NumberName, number | null> & Pick<InvoiceSettings, 'income_category'>

/**
 * Returns the choices for the digits of a number. An invoice that somebody gave a longer number can have set more
 * than can be chosen here, and that is listed too.
 */
export function digitOptions(current: number): SelectOption<number>[] {
  const counts = [1, 2, 3, 4, 5, 6, 7, 8]
  if (!counts.includes(current)) counts.push(current)
  return counts.map((count) => ({ value: count, label: count === 1 ? 'As short as possible' : `At least ${count}` }))
}

/**
 * Returns what is wrong with the start of the numbers, or null.
 */
export function prefixProblem(prefix: string): string | null {
  return /\d$/.test(prefix) ? 'End with a letter or a sign, such as HS- or 2027-.' : null
}

/**
 * Returns the number that the next invoice gets once the draft is saved, or null while that cannot be said.
 */
export function nextInvoiceNumber({ number_prefix, next_number, number_padding }: SettingsDraft): string | null {
  if (next_number === null || prefixProblem(number_prefix)) return null
  return number_prefix.trimStart() + String(next_number).padStart(number_padding, '0')
}

/**
 * Says whether new invoices get a first tax. Without one there is no second.
 */
export function hasFirstTax(draft: SettingsDraft): boolean {
  return (draft.default_tax_percent ?? 0) > 0
}

/**
 * Returns the settings that differ from what is stored. A blank percentage is 0.
 */
export function changedSettings(stored: InvoiceSettings, draft: SettingsDraft): Partial<InvoiceSettingsInput> {
  const { income_category, ...rest } = draft
  const next: InvoiceSettingsInput = {
    ...rest,
    number_prefix: draft.number_prefix.trimStart(),
    next_number: draft.next_number ?? stored.next_number,
    default_discount_percent: draft.default_discount_percent ?? 0,
    default_tax_percent: draft.default_tax_percent ?? 0,
    default_tax2_percent: draft.default_tax2_percent ?? 0,
    income_category_id: income_category.id,
  }
  const changed = new Set(FIELDS.filter((field) => next[field] !== stored[field]))
  // The server takes the second tax away with the first one, and would refuse one that is sent without it.
  if (!hasFirstTax(draft)) for (const field of ['default_tax2_name', 'default_tax2_percent', 'tax2_compound'] as const) changed.delete(field)
  // Without a number the server starts a new prefix at its own next one, which is not the number the person sees here.
  if (changed.has('number_prefix')) changed.add('next_number')
  return Object.fromEntries([...changed].map((field) => [field, next[field]]))
}

/**
 * Explains with an amount what it means to charge the second tax on top of the first. The words have no amount while
 * one of the two is missing, or where it would make no difference.
 */
export function onTopDetail({ default_tax_percent, default_tax2_percent }: SettingsDraft, format: MoneyFormat): string {
  const first = default_tax_percent ?? 0
  const second = default_tax2_percent ?? 0
  // 100 is too little to show a difference in money without cents, such as yen.
  const amount = hasCents(format) ? 100_00 : 10_000_00
  /** Writes the second tax on an amount in cents. */
  const taxOn = (cents: number) => formatCents(roundTo((cents * second) / 100, 0), { format })
  const alone = taxOn(amount)
  const onTop = taxOn(amount + roundTo((amount * first) / 100, 0))
  if (alone === onTop) return 'The second tax is then charged on the amount plus the first tax.'
  const [one, two] = [first, second].map((percent) => `${writePercent(percent, format, PERCENT_DECIMALS)}%`)
  return `On ${formatCents(amount, { format })} with ${one} and ${two}, the second tax is ${onTop}, not ${alone}.`
}
