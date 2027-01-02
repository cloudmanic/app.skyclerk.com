//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { signInForTest } from '../test/render'
import type { BusinessProfile } from './business-profile'
import type { InvoiceSettings } from './invoice-settings'
import type { Member } from './members'
import type { TimeSettings } from './time'
import type { Category, Contact, Label, LedgerEntry, StoredFile, Task } from './types'

/**
 * Runs a read hook the way the app does, inside the data cache, so a test can wait for what it loads.
 * The test person is signed in first unless told otherwise.
 */
export function renderApiHook<Result>(hook: () => Result, { signedIn = true }: { signedIn?: boolean } = {}) {
  if (signedIn) signInForTest()
  // Tests must not wait on retries or share loaded data.
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  /** Gives the hook the data cache it needs. */
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
  return { ...renderHook(hook, { wrapper }), client }
}

/** A contact as the server sends one, for tests. */
export function contactFixture(overrides: Partial<Contact> = {}): Contact {
  return {
    id: 51,
    account_id: 1,
    name: 'Home Depot',
    first_name: '',
    last_name: '',
    email: '',
    avatar_url: 'https://cdn.test/avatars/51.png?sig=1',
    address: '',
    city: '',
    state: '',
    zip: '',
    phone: '',
    fax: '',
    website: '',
    account_number: '',
    twitter: '',
    facebook: '',
    linkedin: '',
    country: '',
    ...overrides,
  }
}

/** A stored file as the server sends one, for tests. */
export function fileFixture(overrides: Partial<StoredFile> = {}): StoredFile {
  return { id: 120, account_id: 1, name: 'receipt.pdf', type: 'application/pdf', size: 48213, url: 'https://cdn.test/120_receipt.pdf?sig=1', thumb_600_by_600_url: 'https://cdn.test/120_thumb.jpeg?sig=1', ...overrides }
}

/** A label as the server sends one, for tests. */
export function labelFixture(overrides: Partial<Label> = {}): Label {
  return { id: 4, account_id: 1, name: 'Shop', count: 0, ...overrides }
}

/**
 * An expense entry exactly as the server sends one inside the ledger: the category's kind is the number "1".
 * It is typed as the server's JSON, not as the cleaned entry the API layer returns.
 */
export function rawEntryFixture(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 912,
    account_id: 1,
    contact_id: 51,
    contact: contactFixture(),
    // Noon on the test computer's own clock, so the entry falls on December 14 wherever the tests run.
    date: new Date(2026, 11, 14, 12).toISOString(),
    added_by_id: 7,
    amount: -84.12,
    category_id: 9,
    category: { id: 9, account_id: 1, name: 'Supplies', type: '1', count: 0 },
    note: 'Shelving for the shop',
    lat: 0,
    lon: 0,
    labels: [labelFixture()],
    files: [fileFixture()],
    ...overrides,
  }
}

/** The same entry as the API layer returns it, with the category's kind as a word. */
export function entryFixture(overrides: Partial<LedgerEntry> = {}): LedgerEntry {
  const category: Category = { id: 9, account_id: 1, name: 'Supplies', type: 'expense', count: 0 }
  return { ...(rawEntryFixture() as unknown as LedgerEntry), category, ...overrides }
}

/** The profile of the test business as the server sends it: filled in, with a time zone and without a logo. */
export function profileFixture(overrides: Partial<BusinessProfile> = {}): BusinessProfile {
  return {
    name: 'Hilltop Bakery',
    address_line1: '410 Alder Street',
    address_line2: 'Suite 3',
    city: 'Newberg',
    state: 'OR',
    zip: '97132',
    country: 'United States',
    phone: '(503) 555-0142',
    email: 'hello@hilltop.example',
    website: 'hilltop.example',
    tax_id: 'EIN 12-3456789',
    time_zone: 'America/New_York',
    week_start: 'monday',
    logo: null,
    time_zone_is_set: true,
    currency: 'USD',
    updated_at: '2027-01-04T18:20:11Z',
    ...overrides,
  }
}

/** Invoice settings as the server sends them, for tests: with a prefix, one sales tax and a note, and payments in "Sales". */
export function invoiceSettingsFixture(overrides: Partial<InvoiceSettings> = {}): InvoiceSettings {
  return {
    number_prefix: 'HS-',
    next_number: 43,
    number_padding: 4,
    next_invoice_number: 'HS-0043',
    default_terms: 'net_30',
    default_tax_name: 'Sales tax',
    default_tax_percent: 8.25,
    default_tax2_name: '',
    default_tax2_percent: 0,
    tax2_compound: false,
    default_discount_percent: 0,
    default_subject: '',
    default_notes: 'Thank you for the work. Questions? Just reply to the email.',
    accent_color: '#2e6ea5',
    page_size: 'letter',
    income_category_id: 0,
    income_category: { id: 0, name: 'Sales' },
    updated_at: '2027-01-12T18:04:11Z',
    ...overrides,
  }
}

/** A person in the test business as the server sends one: the signed-in person, as a member. */
export function memberFixture(overrides: Partial<Member> = {}): Member {
  return {
    id: 12,
    user_id: 7,
    name: 'Jane Baker',
    first_name: 'Jane',
    last_name: 'Baker',
    email: 'jane@example.com',
    role: 'member',
    default_rate_cents: null,
    cost_rate_cents: null,
    archived_at: null,
    is_me: true,
    created_at: '2027-01-04T18:20:11Z',
    updated_at: '2027-01-04T18:20:11Z',
    ...overrides,
  }
}

/** A task as the server sends one, for tests: billable with a rate, on every new project, and without time. */
export function taskFixture(overrides: Partial<Task> = {}): Task {
  return {
    id: 31,
    name: 'Consulting',
    billable_by_default: true,
    default_rate_cents: 12000,
    is_default: true,
    archived_at: null,
    active_project_count: 5,
    missing_project_count: 3,
    time_entry_count: 0,
    client_uuid: null,
    ...overrides,
  }
}

/** The time settings as the server sends them for a business that never changed them. */
export function timeSettingsFixture(overrides: Partial<TimeSettings> = {}): TimeSettings {
  return {
    time_format: 'hhmm',
    timer_mode: 'duration',
    rounding_mode: 'none',
    rounding_minutes: 15,
    long_timer_enabled: true,
    long_timer_hours: 10,
    lock_date: '',
    updated_at: null,
    ...overrides,
  }
}
