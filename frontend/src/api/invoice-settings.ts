//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { track } from '../lib/analytics'
import { api } from '../lib/api'
import { useAccountQuery, useKeepReply, type ReadOptions } from './query'

/** When a new invoice is due. An invoice itself can also have "custom", with a day of its own. */
export type DefaultTerms = 'upon_receipt' | 'net_7' | 'net_15' | 'net_30' | 'net_45' | 'net_60'

/** The paper an invoice prints on. */
export type PageSize = 'letter' | 'a4'

/** What can be changed about the invoices of a business. */
export interface InvoiceSettingsInput {
  /** What every number starts with, such as "HS-". */
  number_prefix: string
  /** The number the next invoice gets. */
  next_number: number
  /** The least digits of a number. Zeros fill up a shorter one. */
  number_padding: number
  default_terms: DefaultTerms
  default_tax_name: string
  /** 8.25 means 8.25%. 0 is no tax. */
  default_tax_percent: number
  default_tax2_name: string
  default_tax2_percent: number
  /** The second tax is charged on the amount plus the first tax. */
  tax2_compound: boolean
  default_discount_percent: number
  default_subject: string
  default_notes: string
  /** Such as "#2e6ea5". */
  accent_color: string
  page_size: PageSize
  /** The income category that payments go to. 0 is "Sales". */
  income_category_id: number
}

/** What a new invoice starts with, and how invoices look. */
export interface InvoiceSettings extends InvoiceSettingsInput {
  /** `next_number` as it prints, such as "HS-0043". */
  next_invoice_number: string
  income_category: { id: number; name: string }
  /** Null until somebody saves the settings. */
  updated_at: string | null
}

/**
 * Gets the invoice settings of the open business. They move with every new invoice, because the next number does.
 */
export function getInvoiceSettings(): Promise<InvoiceSettings> {
  return api.get<InvoiceSettings>('/invoice-settings')
}

/**
 * The invoice settings of the open business. Only the owner and admins may ask for them.
 */
export function useInvoiceSettings(options?: ReadOptions) {
  return useAccountQuery(['invoice-settings'], getInvoiceSettings, options)
}

/**
 * Changes some of the settings and returns all of them as stored. Send only what changed: the server keeps the rest,
 * and it checks the next number only when it gets one.
 */
export async function saveInvoiceSettings(changes: Partial<InvoiceSettingsInput>): Promise<InvoiceSettings> {
  const saved = await api.put<InvoiceSettings>('/invoice-settings', changes)
  track('invoice-settings-update')
  return saved
}

/**
 * Returns a function that waits for a change to the settings and then shows its reply everywhere.
 */
export function useKeepInvoiceSettings() {
  return useKeepReply<InvoiceSettings>('invoice-settings')
}
