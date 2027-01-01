//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState, type ReactNode } from 'react'
import { BudgetBar } from '../../design/budget'
import { Pill, WordTabs } from '../../design/buttons'
import { TimerClock } from '../../design/clock'
import { DurationField } from '../../design/duration'
import { RuledStack, SectionLabel } from '../../design/groups'
import { LineTable, Paper, PrintedPaper, type DocumentLine, type DocumentTotal } from '../../design/paper'
import { StatusWord } from '../../design/status'
import { DayStepper, WeekStrip } from '../../design/week'
import { parseDay, toDayString, weekDays } from '../../lib/dates'
import type { DurationFormat } from '../../lib/duration'

const HOUR = 3600

/** The made-up today of the page, so that it looks the same on every day. */
const TODAY = '2026-12-31'

/** The time of each weekday, Monday first. */
const WEEK = [6.5, 7.25, 5.75, 7.25, 0, 0, 0].map((hours) => hours * HOUR)

const LINES: DocumentLine[] = [
  { id: 1, title: 'Design', detail: 'Home page and two inner pages', quantity: 12.5, unit_price_cents: 9500, amount_cents: 118750 },
  { id: 2, title: 'Development', detail: 'Templates and contact form', quantity: 8, unit_price_cents: 11000, amount_cents: 88000 },
  { id: 3, title: 'Stock photos', quantity: 1, unit_price_cents: 4500, amount_cents: 4500 },
]

const TOTALS: DocumentTotal[] = [
  { label: 'Subtotal', amount_cents: 211250 },
  { label: 'Discount (10%)', amount_cents: -21125 },
  { label: 'Total', amount_cents: 190125, strong: true },
]

const STATUSES = [
  { kind: 'invoice', title: 'Invoice', statuses: ['draft', 'sent', 'viewed', 'partial', 'paid', 'late', 'written_off'] },
  { kind: 'estimate', title: 'Estimate', statuses: ['draft', 'sent', 'accepted', 'declined', 'expired'] },
  { kind: 'payment', title: 'Payment', statuses: ['pending', 'succeeded', 'failed', 'partially_refunded', 'refunded', 'disputed'] },
  { kind: 'timer', title: 'Timer', statuses: ['running', 'a new one'] },
] as const

/**
 * The parts for time and documents in their states, all working.
 */
export function TimeParts() {
  const [format, setFormat] = useState<DurationFormat>('hhmm')
  return (
    <section className="flex flex-col gap-[26px]">
      <h2 className="t-title-sm text-ink">Time and documents</h2>
      <WordTabs
        label="Time format"
        value={format}
        onChange={setFormat}
        segments={[
          { value: 'hhmm', label: '1:30' },
          { value: 'decimal', label: '1.50' },
        ]}
      />
      <div className="grid grid-cols-1 gap-x-16 gap-y-10 lg:grid-cols-2 lg:items-start">
        <div className="flex min-w-0 flex-col gap-10">
          <Days format={format} />
          <Durations format={format} />
          <Clocks />
        </div>
        <div className="flex min-w-0 flex-col gap-10">
          <Budgets />
          <Statuses />
          <Part title="LineTable, nothing on it">
            <LineTable lines={[]} totals={[{ label: 'Total', amount_cents: 0, strong: true }]} quantityTitle="Hours" />
          </Part>
        </div>
      </div>
      <div>
        <SectionLabel className="pb-[9px]">Paper, LineTable</SectionLabel>
        <Paper label="Sample invoice">
          <SampleDocument />
        </Paper>
        <PrintedPaper label="Sample invoice">
          <SampleDocument />
        </PrintedPaper>
        <p className="t-meta mt-2.5 text-ink2">Print this page to see the sheet alone.</p>
      </div>
    </section>
  )
}

/**
 * One part under its name.
 */
function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="w-full">
      <SectionLabel>{title}</SectionLabel>
      <div className="pt-[9px]">{children}</div>
    </section>
  )
}

/**
 * Rows under the name of a part, opened by a firm line.
 */
function ListPart({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Part title={title}>
      <RuledStack className="border-t-[1.5px] border-rule2">{children}</RuledStack>
    </Part>
  )
}

/**
 * The steppers and the week, which all show the same day.
 */
function Days({ format }: { format: DurationFormat }) {
  const [day, setDay] = useState('2026-12-30')
  const days = weekDays(parseDay(day) ?? new Date(2026, 11, 30), 'monday').map((date, index) => ({ day: toDayString(date), seconds: WEEK[index] }))
  return (
    <>
      <Part title="DayStepper">
        <div className="flex flex-col gap-3">
          <DayStepper day={day} today={TODAY} onChange={setDay} />
          <DayStepper day={day} today={TODAY} onChange={setDay} step="week" weekStart="monday" />
        </div>
      </Part>
      <ListPart title="WeekStrip">
        <WeekStrip days={days} selected={day} today={TODAY} format={format} onSelect={setDay} />
        <WeekStrip days={days} selected={TODAY} today={TODAY} format={format} hrefFor={(to) => `?day=${to}`} />
      </ListPart>
    </>
  )
}

/**
 * The time field in its states, with what each one last reported under them.
 */
function Durations({ format }: { format: DurationFormat }) {
  const [time, setTime] = useState<number | null>(5400)
  const [blank, setBlank] = useState<number | null>(null)
  const [budget, setBudget] = useState<number | null>(40 * HOUR)
  const [cell, setCell] = useState<number | null>(6300)
  return (
    <div>
      <ListPart title="DurationField">
        <DurationField value={time} onChange={setTime} format={format} />
        <DurationField value={blank} onChange={setBlank} format={format} hint="Leave it blank to start a timer." />
        <DurationField label="Budget" value={budget} onChange={setBudget} format={format} max={100 * HOUR} />
        <DurationField value={null} onChange={() => {}} format={format} problem="Type how long it took." />
        <DurationField label="Locked" value={4500} onChange={() => {}} format={format} disabled />
        <div className="flex min-h-[72px] items-center gap-2.5">
          <span className="t-label w-[86px] shrink-0 text-ink2">Bare</span>
          <div className="w-[88px]">
            <DurationField label="Website refresh, Wednesday" value={cell} onChange={setCell} format={format} bare />
          </div>
        </div>
      </ListPart>
      <p className="t-meta mt-2.5 text-ink2" data-testid="seconds">
        {JSON.stringify({ time, blank, budget, cell })}
      </p>
    </div>
  )
}

/**
 * A clock in both sizes that can be stopped and started again, and one that stands still.
 */
function Clocks() {
  const [counted, setCounted] = useState(0)
  const [startedAt, setStartedAt] = useState<string | null>(() => new Date(Date.now() - 5_047_000).toISOString())

  /** Stops the clock with the time it has, or starts it again from there. */
  function press() {
    if (startedAt) setCounted(counted + Math.floor((Date.now() - Date.parse(startedAt)) / 1000))
    setStartedAt(startedAt ? null : new Date().toISOString())
  }

  return (
    <ListPart title="TimerClock">
      <div className="flex min-h-[92px] flex-wrap items-baseline gap-x-11 gap-y-3 py-4">
        <TimerClock seconds={counted} startedAt={startedAt} />
        <TimerClock seconds={counted} startedAt={startedAt} size="figure" />
        <Pill size="small" onClick={press}>
          {startedAt ? 'Stop' : 'Start'}
        </Pill>
      </div>
      <div className="flex min-h-12 items-center">
        <TimerClock seconds={360000} startedAt={null} />
      </div>
    </ListPart>
  )
}

/**
 * The budget bar in every state.
 */
function Budgets() {
  const rows: [title: string, spent: number, budget: number | null, text: string][] = [
    ['Under', 18, 40, '22:00 left'],
    ['Nearly there', 34.4, 40, '5:36 left'],
    ['All of it', 40, 40, 'nothing left'],
    ['Over', 50, 40, '10:00 over'],
    ['Just over', 40.1, 40, '0:06 over'],
    ['Far over', 4000, 40, '3960:00 over'],
    ['Just started', 0.1, 40, '39:54 left'],
    ['Not started', 0, 40, '40:00 left'],
    ['A budget of 0', 2, 0, '2:00 over'],
    ['No budget', 12, null, 'No budget'],
  ]
  return (
    <ListPart title="BudgetBar">
      {rows.map(([title, spent, budget, text]) => (
        <div key={title} className="flex min-h-[50px] flex-col justify-center gap-2 py-2.5 md:flex-row md:items-center md:gap-0 md:py-0">
          <span className="t-body-strong shrink-0 text-ink md:w-36">{title}</span>
          <BudgetBar spent={spent * HOUR} budget={budget === null ? null : budget * HOUR} text={text} label={`Budget of ${title}`} />
        </div>
      ))}
    </ListPart>
  )
}

/**
 * Every status word, and one that the app does not know. A press makes them land again.
 */
function Statuses() {
  const [landed, setLanded] = useState(0)
  return (
    <div>
      <ListPart title="StatusWord">
        {STATUSES.map(({ kind, title, statuses }) => (
          <div key={kind} className="flex min-h-[50px] items-center gap-2.5 py-2">
            <span className="t-label w-[103px] shrink-0 text-ink2">{title}</span>
            <span key={landed} className="flex min-w-0 flex-wrap gap-x-5 gap-y-3">
              {statuses.map((status) => (
                <StatusWord key={status} kind={kind} status={status} lands={landed > 0} />
              ))}
            </span>
          </div>
        ))}
      </ListPart>
      <Pill size="small" className="mt-3" onClick={() => setLanded(landed + 1)}>
        Land them
      </Pill>
    </div>
  )
}

/**
 * An invoice as a client gets it, to see the sheet with something on it.
 */
function SampleDocument() {
  return (
    <div className="flex flex-col gap-9">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="t-headline text-ink">Hilltop Studio</h3>
          <p className="t-meta mt-2.5 whitespace-pre-line text-ink2">{'410 Alder Street, Suite 3\nNewberg, OR 97132\nhello@hilltopstudio.example'}</p>
        </div>
        <div className="text-right">
          <p className="t-title-sm text-ink">Invoice</p>
          <p className="t-name mt-1 text-ink">HS-0042</p>
        </div>
      </header>
      <LineTable lines={LINES} totals={TOTALS} />
      <div>
        <p className="t-label text-ink2">Note</p>
        <p className="t-slip mt-1 text-ink">Thank you for the work. Questions? Just reply to the email.</p>
      </div>
    </div>
  )
}
