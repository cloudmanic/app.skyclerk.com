//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { Activity } from '../../api/types'
import { formatDateBrief, formatTime, isSameDay, isToday, isYesterday, parseMoment, relativeDay } from '../../lib/dates'
import { fullName } from '../../lib/text'

/** What a line of the log is about. */
export type ActivityKind = 'income' | 'expense' | 'receipt' | 'contact' | 'other'

/** What happened to it. A receipt is changed when it is filed or turned down. */
export type ActivityChange = 'created' | 'updated' | 'deleted' | 'other'

/** What stands at the front of a row. */
export type ActivityFront = { type: 'contact'; name: string } | { type: 'receipt'; rejected: boolean } | { type: 'icon'; icon: 'plus' | 'minus' | 'person' | 'clock' }

/** One line of the log as a row shows it: who it is about, what happened, and where a click leads. */
export interface ActivityLine {
  kind: ActivityKind
  /** The word written in pen at the end of the row. */
  stamp: string
  tone: 'green' | 'red' | 'blue'
  title: string
  /** What was done and by whom, such as "Added by Jane". Empty when the title says it all. */
  detail: string
  /** The entry's amount, or null when the line is not about money. */
  amount: number | null
  /** True when the entry was deleted, which strikes its amount out. */
  deleted: boolean
  front: ActivityFront
  /** Where the row leads, or null when there is nothing left to open. */
  to: string | null
}

const STAMPS: Record<ActivityKind, { stamp: string; tone: ActivityLine['tone'] }> = {
  income: { stamp: 'Income', tone: 'green' },
  expense: { stamp: 'Expense', tone: 'red' },
  receipt: { stamp: 'Snap!Clerk', tone: 'blue' },
  contact: { stamp: 'Contacts', tone: 'blue' },
  other: { stamp: 'Other', tone: 'blue' },
}

const VERBS: Record<ActivityChange, string> = { created: 'Added', updated: 'Changed', deleted: 'Deleted', other: 'Changed' }

/**
 * Reads what a line is about from the server's word for it.
 */
export function activityKind(activity: Pick<Activity, 'action'>): ActivityKind {
  if (activity.action === 'income' || activity.action === 'expense' || activity.action === 'contact') return activity.action
  return activity.action === 'snapclerk' ? 'receipt' : 'other'
}

/**
 * Reads what happened from the server's word for it.
 */
export function activityChange(activity: Pick<Activity, 'sub_action'>): ActivityChange {
  if (activity.sub_action === 'create') return 'created'
  if (activity.sub_action === 'update') return 'updated'
  return activity.sub_action === 'delete' ? 'deleted' : 'other'
}

/**
 * Returns the first name of who did it, or nothing when that person no longer exists.
 */
export function actorName(activity: Pick<Activity, 'user'>): string {
  return (activity.user?.first_name ?? '').trim()
}

/**
 * Returns the id of the entry a line can still open. The server keeps the id after the entry is deleted, so
 * the entry itself must have come along too.
 */
export function openEntryId(activity: Pick<Activity, 'ledger' | 'ledger_id'>): number | null {
  const id = activity.ledger?.id ?? 0
  return id > 0 && activity.ledger_id > 0 ? id : null
}

/**
 * Returns the name of the contact a line is about: the name saved with the line, or else the contact of its
 * entry, by company name first and then by person.
 */
export function contactName(activity: Pick<Activity, 'name' | 'ledger'>): string {
  const saved = (activity.name ?? '').trim()
  if (saved) return saved
  const contact = activity.ledger?.contact
  if (!contact) return ''
  return (contact.name ?? '').trim() || fullName(contact.first_name, contact.last_name)
}

/**
 * Reads a line of the log into what a row shows. Entries are shown by contact and amount, receipts by what
 * became of them, and anything else by the server's own sentence, drawn as plain text.
 */
export function readActivity(activity: Activity): ActivityLine {
  const kind = activityKind(activity)
  const change = activityChange(activity)
  const actor = actorName(activity)
  const entryId = openEntryId(activity)
  const name = contactName(activity)
  const base = { kind, ...STAMPS[kind], amount: null, deleted: false }

  if (kind === 'income' || kind === 'expense') {
    const deleted = change === 'deleted'
    const detail = VERBS[change] + (actor ? ` by ${actor}` : '')
    const to = !deleted && entryId ? `/ledger/${entryId}` : null
    if (!name) return { ...base, title: 'No name', detail, deleted, amount: activity.amount ?? null, front: { type: 'icon', icon: kind === 'income' ? 'plus' : 'minus' }, to }
    return { ...base, title: name, detail, deleted, amount: activity.amount ?? null, front: { type: 'contact', name }, to }
  }

  if (kind === 'receipt') {
    const rejected = change === 'updated' && !(activity.ledger_id > 0)
    if (change === 'created') return { ...base, title: 'Receipt sent in', detail: actor ? `By ${actor}` : '', front: { type: 'receipt', rejected: false }, to: '/snapclerk' }
    if (rejected) return { ...base, title: 'Receipt could not be read', detail: '', front: { type: 'receipt', rejected: true }, to: '/snapclerk' }
    return { ...base, title: 'Receipt turned into an entry', detail: name ? `For ${name}` : '', front: { type: 'receipt', rejected: false }, to: entryId ? `/ledger/${entryId}` : '/snapclerk' }
  }

  // The name on a line about a project is only the project, and the sentence says what happened to it.
  const words = change === 'other' && activity.action !== 'project' ? (activity.name ?? '').trim() || (activity.message ?? '').trim() : (activity.message ?? '').trim() || name
  return {
    ...base,
    title: words || 'Something changed',
    detail: actor ? `By ${actor}` : '',
    front: { type: 'icon', icon: kind === 'contact' ? 'person' : 'clock' },
    to: entryId ? `/ledger/${entryId}` : null,
  }
}

/**
 * Says what happened in one plain sentence, for screen readers: "Jane added an expense of $84.12 for Home Depot."
 * `money` writes an amount without a sign, because the sentence already says which way the money went.
 */
export function activitySentence(activity: Activity, money: (amount: number) => string): string {
  const kind = activityKind(activity)
  const change = activityChange(activity)
  const actor = actorName(activity)
  const name = contactName(activity)

  if (kind === 'income' || kind === 'expense') {
    const verb = change === 'created' ? 'added' : change === 'deleted' ? 'deleted' : 'changed'
    const what = kind === 'income' ? 'income' : 'an expense'
    const whom = name ? ` ${kind === 'income' ? 'from' : 'for'} ${name}` : ''
    return `${actor || 'Someone'} ${verb} ${what} of ${money(Math.abs(activity.amount ?? 0))}${whom}.`
  }
  if (kind === 'receipt') {
    if (change === 'created') return `${actor || 'Someone'} sent in a receipt.`
    const whose = actor ? `${actor}’s receipt` : 'A receipt'
    if (!(activity.ledger_id > 0)) return `${whose} could not be read.`
    return name ? `${whose} was turned into an entry for ${name}.` : `${whose} was turned into an entry.`
  }
  return readActivity(activity).title
}

/**
 * Says when a line happened. In a list grouped by day that is the time, such as "4:12 PM". With `showsDay`,
 * for a list that is not grouped, only today's lines keep the time; older ones say "Yesterday" or "Dec 23".
 */
export function activityWhen(activity: Pick<Activity, 'created_at'>, showsDay: boolean, now: Date = new Date()): string {
  const moment = parseMoment(activity.created_at)
  if (!moment) return ''
  if (showsDay && !isToday(moment, now)) return relativeDay(moment, now)
  return formatTime(moment)
}

/** The lines of the log that happened on one day. */
export interface ActivityDay {
  /** Midnight at the start of the day, on the reader's own clock. */
  day: Date
  /** Latest first. */
  items: Activity[]
}

/**
 * Splits the log, which comes latest first, into days on the reader's own calendar. A line without a readable
 * time stays with the line before it, so nothing is dropped.
 */
export function groupByDay(items: Activity[]): ActivityDay[] {
  const days: ActivityDay[] = []
  for (const item of items) {
    const moment = parseMoment(item.created_at)
    const last = days[days.length - 1]
    if (last && (!moment || isSameDay(last.day, moment))) {
      last.items.push(item)
      continue
    }
    const when = moment ?? new Date(0)
    days.push({ day: new Date(when.getFullYear(), when.getMonth(), when.getDate()), items: [item] })
  }
  return days
}

/**
 * Returns the heading of a day: "Today", "Yesterday" or "Wednesday, December 23".
 */
export function dayTitle(day: Date, now: Date = new Date()): string {
  if (isToday(day, now)) return 'Today'
  if (isYesterday(day, now)) return 'Yesterday'
  return day.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
}

/**
 * Returns the year of a day that is not in this year, for the quiet word after its heading.
 */
export function dayDetail(day: Date, now: Date = new Date()): string | undefined {
  return day.getFullYear() === now.getFullYear() ? undefined : String(day.getFullYear())
}

/**
 * Returns "Viewing 1–25 of 131": how far down the log the screen is. Nothing for an empty log.
 */
export function viewingText(shown: number, total: number): string | null {
  if (shown <= 0) return null
  return `Viewing 1–${shown.toLocaleString('en-US')} of ${Math.max(total, shown).toLocaleString('en-US')}`
}

/**
 * Returns the day of a line as short text, such as "Dec 23", for a tooltip.
 */
export function activityDate(activity: Pick<Activity, 'created_at'>, now: Date = new Date()): string {
  const moment = parseMoment(activity.created_at)
  return moment ? `${formatDateBrief(moment, now)} at ${formatTime(moment)}` : ''
}
