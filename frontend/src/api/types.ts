//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

// The shapes below are written with the server's own key names, so nothing has to be renamed on the way in or out.

/** A business whose books are kept in Skyclerk. */
export interface Account {
  id: number
  name: string
  owner_id: number
  /** How numbers are written, such as "en-US". */
  locale: string
  /** The currency of the books, such as "USD". */
  currency: string
  /** A starred business shows first in lists. Every member of the business sees the same star. */
  starred: boolean
}

/** The signed-in person and the businesses they can open. */
export interface Me {
  id: number
  first_name: string
  last_name: string
  email: string
  accounts: Account[]
}

/** Someone who can open a business. */
export interface User {
  id: number
  first_name: string
  last_name: string
  email: string
  last_activity?: string | null
  /** Only the signed-in person comes with their businesses; everyone else has none here. */
  accounts?: Account[] | null
}

/** Someone asked to join a business who has not signed up yet. */
export interface Invite {
  id: number
  account_id: number
  email: string
  first_name: string
  last_name: string
  /** The note sent with the invitation, as plain text with real line breaks. */
  message: string
  /** What they may do once they join. */
  role: 'admin' | 'member'
  created_at: string
  updated_at?: string
  /** The invitation stops working at this moment, a week after it was sent. */
  expires_at: string
}

/** Whether a category is for money going out or coming in. */
export type CategoryKind = 'expense' | 'income'

/**
 * How the server writes a category's kind. It writes "1" (expense) and "2" (income) inside an entry, and
 * the words when it lists categories. It only accepts the numbers.
 */
export type CategoryType = '1' | '2' | CategoryKind

/**
 * Reads a category's kind from either way the server writes it.
 */
export function categoryKind(type: CategoryType | number | undefined): CategoryKind {
  return type === '2' || type === 2 || type === 'income' ? 'income' : 'expense'
}

/**
 * Writes a category's kind the one way the server accepts it.
 */
export function categoryCode(kind: CategoryKind): '1' | '2' {
  return kind === 'income' ? '2' : '1'
}

/** What an entry is filed under. Every category the API layer returns has its kind as a word. */
export interface Category {
  id: number
  account_id?: number
  name: string
  type: CategoryKind
  /** How many entries use it. */
  count?: number
}

/** A free tag on entries. */
export interface Label {
  id: number
  account_id?: number
  name: string
  /** How many entries use it. */
  count?: number
}

/** Who money came from or went to. */
export interface Contact {
  id: number
  account_id?: number
  /** The company's name. */
  name: string
  first_name: string
  last_name: string
  email: string
  avatar_url?: string
  address: string
  city: string
  state: string
  zip: string
  phone: string
  fax: string
  website: string
  account_number: string
  twitter: string
  facebook: string
  linkedin: string
  country: string
  /**
   * The fields from here on are on a contact that is asked for by itself or in a list of one `kind`. A contact inside
   * an entry has none of them.
   */
  address2?: string
  /** True for somebody the business works for and sends invoices to. */
  is_client?: boolean
  /** When the client was archived. Only a client can be. */
  archived_at?: string | null
  /** The name it goes by: the company, or else the person. */
  display_name?: string
  /** How many of its projects are not archived. */
  active_project_count?: number
  /** Work that is on no invoice yet. */
  unbilled_cents?: number
  /** What is still to be paid on its invoices. */
  outstanding_cents?: number
  /** The part of `outstanding_cents` that is past its due date. */
  late_cents?: number
}

/** Somebody at a client, beside the contact's own email. */
export interface ClientPerson {
  id: number
  contact_id: number
  first_name: string
  last_name: string
  email: string
  title: string
  phone: string
  /** Whether they receive the invoices. */
  invoice_to: boolean
  /** The id that the app gave the person before they were sent. */
  client_uuid: string | null
}

/** A kind of work, such as Design or Meetings. A business has one list of them, and each project uses some. */
export interface Task {
  id: number
  name: string
  /** What a project starts with when the task is added to it. A later change here leaves that project as it is. */
  billable_by_default: boolean
  /** The rate a project starts with, in the same way. 0 is no rate. */
  default_rate_cents: number
  /** Whether every new project starts with this task. */
  is_default: boolean
  /** When the task was archived, or null for one that can be picked. */
  archived_at: string | null
  /** How many active projects have the task, and how many do not. Together they are all active projects. */
  active_project_count: number
  missing_project_count: number
  /** A task with time can only be archived. */
  time_entry_count: number
  /** The id that the app gave the task before it was sent. */
  client_uuid: string | null
}

/** How a client pays for a project: by the hour, one fee, or nothing. */
export type ProjectType = 'time_materials' | 'fixed_fee' | 'non_billable'

/** Where the rate of an hour comes from. */
export type BillBy = 'none' | 'project' | 'task' | 'person'

/** What the work on a project is measured against. */
export type BudgetBy = 'none' | 'project_hours' | 'project_fees' | 'task_hours' | 'task_fees' | 'person_hours'

/** A task on a project, with the settings it has there. */
export interface ProjectTask {
  task_id: number
  name: string
  billable: boolean
  /** Used when the project bills by task. 0 is no rate. */
  rate_cents: number
  /** Null is not counted, and 0 is over from the first second. */
  budget_seconds: number | null
  budget_cents: number | null
  /** False when the task is archived in the business. */
  is_active: boolean
  has_time: boolean
}

/** A person with a rate or hours of their own on a project. Everybody else can track time there too. */
export interface ProjectMember {
  user_id: number
  name: string
  /** Null is the person's own rate in the business, and 0 is free. */
  rate_cents: number | null
  /** Null is not counted, and 0 is over from the first second. */
  budget_seconds: number | null
}

/** What a project and its row in a list share. */
interface ProjectBase {
  id: number
  /** The client by the name it goes by. */
  client: { id: number; name: string }
  name: string
  code: string
  /** The two days for planning, as "2027-01-11" or blank. They never stop anybody from tracking time. */
  starts_on: string
  ends_on: string
  type: ProjectType
  bill_by: BillBy
  rate_cents: number
  /** The price of a fixed fee. 0 is not decided yet. */
  fee_cents: number
  budget_by: BudgetBy
  budget_seconds: number
  budget_cents: number
  /** True when the budget starts again on the 1st of each month. */
  budget_is_monthly: boolean
  active_task_count: number
  archived_at: string | null
  created_at: string
  updated_at: string
}

/**
 * A project in a list. Its budget is the size of the whole: the sum of the parts for a budget of each task or person,
 * and the fee for a fixed fee without an amount of its own.
 */
export interface ProjectRow extends ProjectBase {
  /** The time of everybody in the month that was asked for. */
  month_seconds: number
  unbilled_cents: number
}

/**
 * A project with everything about it. An amount that its type or its budget does not use is kept all the same, so look
 * at `type`, `bill_by` or `budget_by` before using one.
 */
export interface Project extends ProjectBase {
  /** For the business only. */
  notes: string
  fee_schedule: string
  /** Whether time that nobody pays for counts in a budget of hours. */
  budget_includes_non_billable: boolean
  budget_includes_expenses: boolean
  budget_alert_enabled: boolean
  /** How much of the budget is used when the email goes out. */
  budget_alert_percent: number
  tasks: ProjectTask[]
  /** Tasks that were taken off the project and have time. */
  removed_tasks: Array<Pick<ProjectTask, 'task_id' | 'name'>>
  members: ProjectMember[]
  /** How many entries of time it has, how many of those are on an invoice, and how many invoices it has. */
  usage: { time_entries: number; invoiced_entries: number; invoices: number }
  /** The id that the app gave the project before it was sent. */
  client_uuid: string | null
}

/** A stored file, such as a receipt. */
export interface StoredFile {
  id: number
  account_id?: number
  name: string
  /** The MIME type. */
  type: string
  size: number
  url: string
  thumb_600_by_600_url: string
}

/** One line of the books. Income is above zero and an expense is below. */
export interface LedgerEntry {
  id: number
  account_id?: number
  contact_id?: number
  category_id?: number
  /** The person who made the entry. It has to be sent back on every save, or the server forgets it. */
  added_by_id?: number
  date: string
  amount: number
  note: string
  lat: number
  lon: number
  contact: Contact
  category: Category
  labels: Label[]
  files: StoredFile[]
}

/** A receipt sent in to be read and filed. */
export interface SnapClerk {
  id: number
  account_id?: number
  added_by_id?: number
  /** "Pending", "Processed" or "Rejected". */
  status: string
  file_id?: number
  file: StoredFile
  /** The entry the receipt became, or 0. */
  ledger_id: number
  amount: number
  contact: string
  category: string
  labels: string
  note: string
  lat?: string
  lon?: string
  created_at: string
  /** When the receipt was read or turned down. Null until then. */
  processed_at?: string | null
}

/** Something that happened in a business. */
export interface Activity {
  id: number
  account_id?: number
  user_id?: number
  /** The contact's name at the time. */
  name: string
  /** "income", "expense", "snapclerk" or "project". */
  action: string
  /** "create", "update", "delete" or, for a project, "reprice". */
  sub_action: string
  /** The server's own sentence for what happened. */
  message: string
  amount: number
  /** Who did it. Their id is 0 when they no longer exist. */
  user: User
  /** The entry it was about, or null when there is none or it has since been deleted. */
  ledger: LedgerEntry | null
  /** The id of the entry it was about, kept even after that entry is deleted. */
  ledger_id: number
  contact_id: number
  label_id: number
  category_id: number
  snapclerk_id: number
  created_at: string
  updated_at?: string
}

/** How a business pays for Skyclerk. */
export interface Billing {
  id: number
  /** "Monthly" or "Yearly". */
  subscription: string
  /** "Trial", "Active", "Expired" or "Delinquent". */
  status: string
  /** "None", "Stripe" or "Apple In-App". */
  payment_processor: string
  trial_expire: string | null
  card_brand: string
  card_last_4: string
  card_exp_month: number
  card_exp_year: number
  /** The paid period. Both are null when there is no subscription. */
  current_period_start: string | null
  current_period_end: string | null
  created_at?: string
  updated_at?: string
}

/** One past charge for the Skyclerk subscription. */
export interface SubscriptionCharge {
  date: string
  amount: number
  transaction: string
  payment_method: string
  invoice_url: string
}

/** A name with an amount, as the reports return. */
export interface NameAmount {
  name: string
  amount: number
}

/** Money in and out over one period. `date` is "2026-08", "2026-Q3" or "2026". */
export interface PnlPeriod {
  date: string
  profit: number
  income: number
  /** Below zero. */
  expense: number
}

/** The year's profit so far, for the line at the top of the app. */
export interface PnlCurrentYear {
  year: number
  value: number
}

/** A category or label with how many entries use it. */
export interface NameCount {
  id: number
  name: string
  count: number
}

/** A year with how many entries fall in it. */
export interface YearCount {
  year: number
  count: number
}

/** What the ledger can be narrowed by: only years, labels and categories that have entries. */
export interface LedgerSummary {
  years: YearCount[]
  labels: NameCount[]
  categories: NameCount[]
}

/** The totals of every entry that matches a set of filters. */
export interface LedgerPlSummary {
  income: number
  /** Below zero. */
  expense: number
  profit: number
}
