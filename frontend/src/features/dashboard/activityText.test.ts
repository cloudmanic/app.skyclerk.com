//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  activityChange,
  activityDate,
  activityKind,
  activitySentence,
  activityWhen,
  actorName,
  contactName,
  dayDetail,
  dayTitle,
  groupByDay,
  openEntryId,
  readActivity,
  viewingText,
} from './activityText'
import { contactFixture, entryFixture } from '../../api/testing'
import { makeActivity } from './testData'

/** Puts the clock back where the test run started, so one test's time zone never leaks into the next. */
afterEach(() => {
  vi.unstubAllEnvs()
})

/** Writes an amount as dollars and cents, the way the screens pass a formatter in. */
const money = (amount: number) => `$${amount.toFixed(2)}`

describe('reading the server’s words', () => {
  it('knows what a line is about', () => {
    expect(activityKind({ action: 'income' })).toBe('income')
    expect(activityKind({ action: 'expense' })).toBe('expense')
    expect(activityKind({ action: 'snapclerk' })).toBe('receipt')
    expect(activityKind({ action: 'contact' })).toBe('contact')
    expect(activityKind({ action: 'other' })).toBe('other')
    expect(activityKind({ action: '' })).toBe('other')
  })

  it('knows what happened', () => {
    expect(activityChange({ sub_action: 'create' })).toBe('created')
    expect(activityChange({ sub_action: 'update' })).toBe('updated')
    expect(activityChange({ sub_action: 'delete' })).toBe('deleted')
    expect(activityChange({ sub_action: 'other' })).toBe('other')
  })

  it('reads who did it', () => {
    expect(actorName(makeActivity())).toBe('Jane')
    expect(actorName(makeActivity({ user: { id: 7, first_name: ' Jo ', last_name: '', email: '' } }))).toBe('Jo')
    expect(actorName(makeActivity({ user: { id: 0, first_name: '', last_name: '', email: '' } }))).toBe('')
  })

  it('only opens an entry that still exists', () => {
    expect(openEntryId(makeActivity())).toBe(912)
    expect(openEntryId(makeActivity({ ledger: null }))).toBeNull()
    expect(openEntryId(makeActivity({ ledger: entryFixture({ id: 0 }) }))).toBeNull()
    expect(openEntryId(makeActivity({ ledger_id: 0 }))).toBeNull()
  })

  it('takes the contact’s name from the line, then from its entry', () => {
    expect(contactName(makeActivity())).toBe('Home Depot')
    expect(contactName(makeActivity({ name: ' ' }))).toBe('Home Depot')
    expect(contactName(makeActivity({ name: '', ledger: entryFixture({ contact: contactFixture({ name: '', first_name: 'Ada', last_name: 'Byron' }) }) }))).toBe('Ada Byron')
    expect(contactName(makeActivity({ name: '', ledger: null }))).toBe('')
  })
})

describe('readActivity', () => {
  it('shows a new expense by its contact and amount, and leads to the entry', () => {
    expect(readActivity(makeActivity())).toEqual({
      kind: 'expense',
      stamp: 'Expense',
      tone: 'red',
      title: 'Home Depot',
      detail: 'Added by Jane',
      amount: -84.12,
      deleted: false,
      front: { type: 'contact', name: 'Home Depot' },
      to: '/ledger/912',
    })
  })

  it('shows income in green', () => {
    const line = readActivity(makeActivity({ action: 'income', sub_action: 'update', amount: 420, name: 'Acme Design' }))
    expect(line).toMatchObject({ kind: 'income', stamp: 'Income', tone: 'green', title: 'Acme Design', detail: 'Changed by Jane', amount: 420, to: '/ledger/912' })
  })

  it('strikes a deleted entry out and leads nowhere', () => {
    const line = readActivity(makeActivity({ sub_action: 'delete', ledger: null }))
    expect(line).toMatchObject({ detail: 'Deleted by Jane', deleted: true, to: null, amount: -84.12 })
  })

  it('does not lead to an entry that was added and has since been deleted', () => {
    expect(readActivity(makeActivity({ ledger: null })).to).toBeNull()
    expect(readActivity(makeActivity({ ledger: null })).deleted).toBe(false)
  })

  it('leaves out who did it when that person is gone', () => {
    expect(readActivity(makeActivity({ user: { id: 0, first_name: '', last_name: '', email: '' } })).detail).toBe('Added')
  })

  it('still shows an entry whose contact has no name', () => {
    const line = readActivity(makeActivity({ name: ' ', ledger: entryFixture({ contact: contactFixture({ name: '' }) }) }))
    expect(line).toMatchObject({ title: 'No name', amount: -84.12, front: { type: 'icon', icon: 'minus' }, to: '/ledger/912' })
    expect(readActivity(makeActivity({ action: 'income', name: '', ledger: null })).front).toEqual({ type: 'icon', icon: 'plus' })
  })

  it('never shows markup as markup: a name is plain text', () => {
    const line = readActivity(makeActivity({ name: '<img src=x onerror=alert(1)>' }))
    expect(line.title).toBe('<img src=x onerror=alert(1)>')
  })

  it('shows a receipt that was sent in, and leads to Snap!Clerk', () => {
    const line = readActivity(makeActivity({ action: 'snapclerk', sub_action: 'create', name: '', amount: 0, ledger: null, ledger_id: 0, snapclerk_id: 5 }))
    expect(line).toEqual({
      kind: 'receipt',
      stamp: 'Snap!Clerk',
      tone: 'blue',
      title: 'Receipt sent in',
      detail: 'By Jane',
      amount: null,
      deleted: false,
      front: { type: 'receipt', rejected: false },
      to: '/snapclerk',
    })
  })

  it('shows a receipt that became an entry, and leads to that entry', () => {
    const line = readActivity(makeActivity({ action: 'snapclerk', sub_action: 'update', name: '', amount: 0, snapclerk_id: 5 }))
    expect(line).toMatchObject({ title: 'Receipt turned into an entry', detail: 'For Home Depot', to: '/ledger/912', amount: null, front: { type: 'receipt', rejected: false } })
  })

  it('leads a filed receipt to Snap!Clerk once its entry is gone', () => {
    const line = readActivity(makeActivity({ action: 'snapclerk', sub_action: 'update', name: '', ledger: null, ledger_id: 912 }))
    expect(line).toMatchObject({ title: 'Receipt turned into an entry', detail: '', to: '/snapclerk' })
  })

  it('shows a receipt that could not be read', () => {
    const line = readActivity(makeActivity({ action: 'snapclerk', sub_action: 'update', name: '', ledger: null, ledger_id: 0 }))
    expect(line).toMatchObject({ title: 'Receipt could not be read', detail: '', to: '/snapclerk', front: { type: 'receipt', rejected: true } })
  })

  it('shows anything else by the server’s sentence', () => {
    const line = readActivity(makeActivity({ action: 'contact', sub_action: 'create', message: 'Jane added a contact.', name: '', ledger: null, ledger_id: 0 }))
    expect(line).toMatchObject({ kind: 'contact', stamp: 'Contacts', tone: 'blue', title: 'Jane added a contact.', detail: 'By Jane', to: null, front: { type: 'icon', icon: 'person' } })
  })

  it('shows a line of the "other" kind by its name', () => {
    const line = readActivity(makeActivity({ action: 'other', sub_action: 'other', name: 'Imported 40 entries', message: 'ignored', ledger: null, ledger_id: 0 }))
    expect(line).toMatchObject({ kind: 'other', stamp: 'Other', title: 'Imported 40 entries', front: { type: 'icon', icon: 'clock' } })
  })

  it('shows a line about a project by the server’s sentence, because the name is only the project', () => {
    const message = 'Jane updated the rate of unbilled time on Website refresh (+310.00).'
    const line = readActivity(makeActivity({ action: 'project', sub_action: 'reprice', name: 'Website refresh', message, amount: 310, ledger: null, ledger_id: 0 }))
    expect(line).toMatchObject({ kind: 'other', stamp: 'Other', title: message, detail: 'By Jane', amount: null, to: null })
    expect(readActivity(makeActivity({ action: 'project', sub_action: 'reprice', name: 'Website refresh', message: '', ledger: null, ledger_id: 0 })).title).toBe('Website refresh')
  })

  it('has something to say when the server said nothing', () => {
    expect(readActivity(makeActivity({ action: 'mystery', sub_action: 'other', name: '', message: '', ledger: null, ledger_id: 0 })).title).toBe('Something changed')
  })
})

describe('activitySentence', () => {
  it('says who added, changed or deleted what', () => {
    expect(activitySentence(makeActivity(), money)).toBe('Jane added an expense of $84.12 for Home Depot.')
    expect(activitySentence(makeActivity({ action: 'income', sub_action: 'update', amount: 100, name: 'Acme' }), money)).toBe('Jane changed income of $100.00 from Acme.')
    expect(activitySentence(makeActivity({ sub_action: 'delete', amount: -25, name: 'Acme', ledger: null }), money)).toBe('Jane deleted an expense of $25.00 for Acme.')
  })

  it('says "Someone" for a person who is gone, and leaves a missing contact out', () => {
    expect(activitySentence(makeActivity({ user: { id: 0, first_name: '', last_name: '', email: '' }, name: '', ledger: null }), money)).toBe('Someone added an expense of $84.12.')
  })

  it('says what became of a receipt', () => {
    const receipt = { action: 'snapclerk', name: '', amount: 0 }
    expect(activitySentence(makeActivity({ ...receipt, sub_action: 'create', ledger: null, ledger_id: 0 }), money)).toBe('Jane sent in a receipt.')
    expect(activitySentence(makeActivity({ ...receipt, sub_action: 'update' }), money)).toBe('Jane’s receipt was turned into an entry for Home Depot.')
    expect(activitySentence(makeActivity({ ...receipt, sub_action: 'update', ledger: null }), money)).toBe('Jane’s receipt was turned into an entry.')
    expect(activitySentence(makeActivity({ ...receipt, sub_action: 'update', ledger: null, ledger_id: 0 }), money)).toBe('Jane’s receipt could not be read.')
    expect(activitySentence(makeActivity({ ...receipt, sub_action: 'update', ledger: null, ledger_id: 0, user: { id: 0, first_name: '', last_name: '', email: '' } }), money)).toBe(
      'A receipt could not be read.',
    )
  })

  it('falls back to the title for anything else', () => {
    expect(activitySentence(makeActivity({ action: 'contact', message: 'Jane added a contact.' }), money)).toBe('Jane added a contact.')
  })
})

describe('activityWhen', () => {
  const now = new Date(2026, 11, 29, 15, 0)
  /** A moment on the reader's own clock, written the way the server writes moments. */
  const at = (year: number, month: number, day: number, hour = 9, minute = 5) => ({ created_at: new Date(year, month, day, hour, minute).toISOString() })

  it('gives the time in a list grouped by day', () => {
    expect(activityWhen(at(2026, 11, 23, 16, 12), false, now)).toBe('4:12 PM')
    expect(activityWhen(at(2026, 11, 29, 9, 5), false, now)).toBe('9:05 AM')
  })

  it('gives the day in a list that is not grouped, except for today', () => {
    expect(activityWhen(at(2026, 11, 29, 9, 5), true, now)).toBe('9:05 AM')
    expect(activityWhen(at(2026, 11, 28), true, now)).toBe('Yesterday')
    expect(activityWhen(at(2026, 11, 23), true, now)).toBe('Dec 23')
    expect(activityWhen(at(2025, 11, 23), true, now)).toBe('Dec 23, 2025')
  })

  it('knows yesterday across the turn of a year and the end of February', () => {
    expect(activityWhen(at(2026, 11, 31), true, new Date(2027, 0, 1, 8))).toBe('Yesterday')
    expect(activityWhen(at(2028, 1, 29), true, new Date(2028, 2, 1, 8))).toBe('Yesterday')
    expect(activityWhen(at(2027, 1, 28), true, new Date(2027, 2, 1, 8))).toBe('Yesterday')
  })

  it('is empty for a time it cannot read', () => {
    expect(activityWhen({ created_at: 'not a time' }, true, now)).toBe('')
    expect(activityDate({ created_at: '' }, now)).toBe('')
  })

  it('writes the day and the time out for a tooltip', () => {
    expect(activityDate(at(2026, 11, 23, 16, 12), now)).toBe('Dec 23 at 4:12 PM')
    expect(activityDate(at(2025, 11, 23, 16, 12), now)).toBe('Dec 23, 2025 at 4:12 PM')
  })
})

describe('groupByDay', () => {
  it('splits the log into days, latest first', () => {
    const days = groupByDay([
      makeActivity({ id: 3, created_at: new Date(2026, 11, 29, 10).toISOString() }),
      makeActivity({ id: 2, created_at: new Date(2026, 11, 29, 0, 0).toISOString() }),
      makeActivity({ id: 1, created_at: new Date(2026, 11, 28, 23, 59).toISOString() }),
    ])
    expect(days.map((day) => day.items.map((item) => item.id))).toEqual([[3, 2], [1]])
    expect(days[0].day).toEqual(new Date(2026, 11, 29))
    expect(days[1].day).toEqual(new Date(2026, 11, 28))
  })

  it('is empty for an empty log', () => {
    expect(groupByDay([])).toEqual([])
  })

  it('splits across the turn of a year and a leap day', () => {
    const days = groupByDay([
      makeActivity({ id: 4, created_at: new Date(2028, 2, 1, 0, 1).toISOString() }),
      makeActivity({ id: 3, created_at: new Date(2028, 1, 29, 23, 59).toISOString() }),
      makeActivity({ id: 2, created_at: new Date(2028, 0, 1, 0, 0).toISOString() }),
      makeActivity({ id: 1, created_at: new Date(2027, 11, 31, 23, 59, 59).toISOString() }),
    ])
    expect(days.map((day) => [day.day.getFullYear(), day.day.getMonth() + 1, day.day.getDate()])).toEqual([
      [2028, 3, 1],
      [2028, 2, 29],
      [2028, 1, 1],
      [2027, 12, 31],
    ])
  })

  it('keeps a line without a readable time with the line before it', () => {
    const days = groupByDay([makeActivity({ id: 2, created_at: new Date(2026, 11, 29, 10).toISOString() }), makeActivity({ id: 1, created_at: '' })])
    expect(days).toHaveLength(1)
    expect(days[0].items.map((item) => item.id)).toEqual([2, 1])
  })

  it('groups by the reader’s own calendar, not the server’s', () => {
    // One moment in time: late evening on the 28th in Los Angeles is already the 29th in UTC and in Auckland.
    const items = [makeActivity({ id: 2, created_at: '2026-12-29T07:30:00Z' }), makeActivity({ id: 1, created_at: '2026-12-28T20:00:00Z' })]

    vi.stubEnv('TZ', 'America/Los_Angeles')
    let days = groupByDay(items)
    expect(days.map((day) => day.day.getDate())).toEqual([28])
    expect(days[0].items).toHaveLength(2)

    vi.stubEnv('TZ', 'UTC')
    days = groupByDay(items)
    expect(days.map((day) => day.day.getDate())).toEqual([29, 28])

    vi.stubEnv('TZ', 'Pacific/Auckland')
    days = groupByDay(items)
    expect(days.map((day) => day.day.getDate())).toEqual([29])
  })

  it('reads the offset the server writes with a moment', () => {
    vi.stubEnv('TZ', 'America/New_York')
    const days = groupByDay([makeActivity({ created_at: '2026-12-28T23:30:00.123456-08:00' })])
    // Half past eleven at night in Los Angeles is half past two the next morning in New York.
    expect([days[0].day.getMonth() + 1, days[0].day.getDate()]).toEqual([12, 29])
  })
})

describe('day headings', () => {
  const now = new Date(2026, 11, 29, 15, 0)

  it('says Today, Yesterday, or the day written out', () => {
    expect(dayTitle(new Date(2026, 11, 29), now)).toBe('Today')
    expect(dayTitle(new Date(2026, 11, 28), now)).toBe('Yesterday')
    expect(dayTitle(new Date(2026, 11, 23), now)).toBe('Wednesday, December 23')
  })

  it('adds the year only for another year', () => {
    expect(dayDetail(new Date(2026, 0, 1), now)).toBeUndefined()
    expect(dayDetail(new Date(2025, 11, 31), now)).toBe('2025')
  })

  it('calls the last day of the old year yesterday on New Year’s Day', () => {
    expect(dayTitle(new Date(2026, 11, 31), new Date(2027, 0, 1, 0, 30))).toBe('Yesterday')
  })
})

describe('viewingText', () => {
  it('says how far down the log the screen is', () => {
    expect(viewingText(25, 131)).toBe('Viewing 1–25 of 131')
    expect(viewingText(30, 30)).toBe('Viewing 1–30 of 30')
    expect(viewingText(1250, 2600)).toBe('Viewing 1–1,250 of 2,600')
  })

  it('never shows more on screen than the log has', () => {
    expect(viewingText(26, 25)).toBe('Viewing 1–26 of 26')
  })

  it('says nothing for an empty log', () => {
    expect(viewingText(0, 0)).toBeNull()
  })
})
