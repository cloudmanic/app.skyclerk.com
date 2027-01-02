//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState, type ReactNode } from 'react'
import { Archive, Copy, Pencil, Trash2 } from 'lucide-react'
import { Pill, WordTabs } from '../../design/buttons'
import { RadioGroup, Toggle } from '../../design/choices'
import { DurationField } from '../../design/duration'
import { CheckboxRow, DateField, NoteField, PickerRow, TextField } from '../../design/fields'
import { AddRow, Disclosure, RuledStack, SectionLabel } from '../../design/groups'
import { Menu, type MenuItem } from '../../design/menu'
import { MoneyField, NumberField, PercentField } from '../../design/numbers'
import { Screen, Sheet } from '../../design/screen'
import { SelectField } from '../../design/select'
import { EmptyState } from '../../design/states'
import { DataTable, type Column, type TableSort } from '../../design/table'
import { cx } from '../../lib/cx'
import { MoneyFormatContext, useCents, type MoneyFormat } from '../../lib/money'
import { TimeParts } from './TimeParts'

/** A made-up project to fill the table with. */
interface Project {
  id: number
  name: string
  client: string
  type: string
  hours: number
  unbilled: number
}

const PROJECTS: Project[] = [
  { id: 1, name: 'Website refresh', client: 'Acme Studio', type: 'Hourly', hours: 42.5, unbilled: 403750 },
  { id: 2, name: 'Brand guide', client: 'Bluebird Coffee', type: 'Hourly', hours: 11.25, unbilled: 106875 },
  { id: 3, name: 'Spring catalog', client: 'Harbor Print Co', type: 'Fixed fee', hours: 18, unbilled: 120000 },
  { id: 4, name: 'Online store with a name that is much too long for its column', client: 'Northwind Traders', type: 'Hourly', hours: 27.75, unbilled: 263625 },
]

const TERMS = [0, 15, 30, 45].map((days) => ({ value: days, label: days === 0 ? 'Due on receipt' : `Net ${days}` }))

const COUNTRIES = [
  'Austria',
  'Brazil',
  'Canada',
  'Denmark',
  'France',
  'Germany',
  'Mexico',
  'Portugal',
  'São Tomé and Príncipe',
  'United Kingdom',
  'United States',
].map((name) => ({ value: name, label: name, detail: name === 'Brazil' ? 'Brasil' : undefined, disabled: name === 'Denmark' }))

const DOLLARS: MoneyFormat = { currency: 'USD', locale: 'en-US' }
const EUROS: MoneyFormat = { currency: 'EUR', locale: 'de-DE' }

/**
 * The parts of the design system in their states, all working. Only the sandbox of a pull request has this page,
 * so that a change to a part can be looked at before any screen uses it.
 */
export function PartsScreen() {
  const [currency, setCurrency] = useState('USD')
  return (
    <MoneyFormatContext.Provider value={currency === 'EUR' ? EUROS : DOLLARS}>
      <Screen title="Parts" width="wide" hero={<HeroMenu />}>
        <h2 className="t-title-sm text-ink">Forms and tables</h2>
        <WordTabs
          label="Currency"
          value={currency}
          onChange={setCurrency}
          segments={[
            { value: 'USD', label: 'Dollars' },
            { value: 'EUR', label: 'Euros' },
          ]}
        />
        {/* The other currency starts the fields again, as another business does in the app. */}
        <div key={currency} className="grid grid-cols-1 gap-x-16 gap-y-10 lg:grid-cols-2 lg:items-start">
          <div className="flex min-w-0 flex-col gap-10">
            <Tables />
            <Selects />
            <Part title="Menu">
              <div className="flex items-center gap-4 pt-2">
                <Menu label="More for Website refresh" items={menuItems(() => {})} />
                <Menu label="Actions" items={menuItems(() => {})} trigger={(props) => <Pill {...props}>Actions</Pill>} />
              </div>
            </Part>
            <InSheet />
          </div>
          <div className="flex min-w-0 flex-col gap-10">
            <Numbers />
            <WideLabels />
            <Choices />
            <InRows />
          </div>
        </div>
        <TimeParts />
      </Screen>
    </MoneyFormatContext.Provider>
  )
}

interface PartProps {
  title: string
  /** Draws the firm line that opens a list. A table brings its own. */
  isList?: boolean
  children: ReactNode
}

/**
 * One part under its name.
 */
function Part({ title, isList, children }: PartProps) {
  return (
    <section className="w-full">
      <SectionLabel className={cx(isList && 'pb-[9px]')}>{title}</SectionLabel>
      {isList ? <RuledStack className="border-t-[1.5px] border-rule2">{children}</RuledStack> : children}
    </section>
  )
}

/**
 * Returns the items of a row menu: two that work, one that is switched off and one that destroys.
 */
function menuItems(onSelect: (id: string) => void): MenuItem[] {
  return [
    { id: 'edit', label: 'Edit', icon: <Pencil size={17} strokeWidth={2.4} />, onSelect: () => onSelect('edit') },
    { id: 'duplicate', label: 'Duplicate', icon: <Copy size={17} strokeWidth={2.4} />, onSelect: () => onSelect('duplicate') },
    { id: 'archive', label: 'Archive', icon: <Archive size={17} strokeWidth={2.4} />, disabled: true, onSelect: () => onSelect('archive') },
    { id: 'delete', label: 'Delete', icon: <Trash2 size={17} strokeWidth={2.4} />, danger: true, onSelect: () => onSelect('delete') },
  ]
}

/**
 * A menu on the dark hero, where the page's colours are turned around and the menu must keep its own.
 */
function HeroMenu() {
  return (
    <div className="mt-3">
      <Menu label="More for this page" size="regular" items={menuItems(() => {})} />
    </div>
  )
}

/**
 * The table with rows that can be sorted and opened, and the table with nothing in it.
 */
function Tables() {
  const cents = useCents()
  const [sort, setSort] = useState<TableSort>({ id: 'name', direction: 'asc' })
  const [last, setLast] = useState('Press a row or its menu.')
  const columns: Column<Project>[] = [
    {
      id: 'name',
      title: 'Project',
      sortable: true,
      cell: (project) => (
        <>
          <span className="t-name block truncate text-ink">{project.name}</span>
          <span className="t-meta mt-1 block truncate text-ink2">{project.client}</span>
        </>
      ),
    },
    { id: 'type', title: 'Type', cell: (project) => project.type, hidesWhenNarrow: true },
    { id: 'hours', title: 'Hours', align: 'right', sortable: true, cell: (project) => project.hours.toFixed(2), total: <span className="t-money">{PROJECTS.reduce((sum, project) => sum + project.hours, 0).toFixed(2)}</span> },
    { id: 'unbilled', title: 'Unbilled', align: 'right', sortable: true, cell: (project) => cents(project.unbilled), total: cents(PROJECTS.reduce((sum, project) => sum + project.unbilled, 0)) },
    {
      id: 'menu',
      title: 'Actions',
      hidesTitle: true,
      align: 'right',
      width: '72px',
      cell: (project) => <Menu label={`More for ${project.name}`} items={menuItems((id) => setLast(`${id}: ${project.name}`))} />,
    },
  ]
  const key = sort.id as 'name' | 'hours' | 'unbilled'
  const turn = sort.direction === 'asc' ? 1 : -1
  const rows = [...PROJECTS].sort((a, b) => (a[key] < b[key] ? -turn : a[key] > b[key] ? turn : 0))
  return (
    <>
      <Part title="DataTable">
        <DataTable
          label="Projects"
          columns={columns}
          rows={rows}
          rowKey={(project) => project.id}
          rowLabel={(project) => project.name}
          onRowPress={(project) => setLast(`Opened: ${project.name}`)}
          sort={sort}
          onSort={setSort}
          totalTitle="Total"
          lastRow={<AddRow title="Add a project" onClick={() => setLast('Add a project.')} />}
        />
        <p className="t-meta mt-2.5 text-ink2" role="status">
          {last}
        </p>
      </Part>
      <Part title="DataTable, nothing in it">
        <DataTable
          label="No projects"
          columns={columns.slice(0, 3)}
          rows={[]}
          rowKey={(project) => project.id}
          totalTitle="Total"
          empty={<EmptyState title="No projects yet" message="Add the first one and start the clock." />}
        />
      </Part>
      <StackedTable />
    </>
  )
}

/**
 * A table whose fields move to a second line of their row on a phone.
 */
function StackedTable() {
  const [tasks, setTasks] = useState([
    { id: 1, name: 'Design', isOn: true, bills: true, rate: 9500 as number | null, seconds: 72_000 as number | null },
    { id: 2, name: 'Meetings', isOn: true, bills: false, rate: 9500 as number | null, seconds: null as number | null },
    { id: 3, name: 'Travel', isOn: false, bills: true, rate: null as number | null, seconds: null as number | null },
  ])
  type Task = (typeof tasks)[number]

  /** Changes one task. */
  function change(id: number, changes: Partial<Task>) {
    setTasks((was) => was.map((task) => (task.id === id ? { ...task, ...changes } : task)))
  }

  const columns: Column<Task>[] = [
    { id: 'task', title: 'Task', cell: (task) => <CheckboxRow label={task.name} checked={task.isOn} onChange={(isOn) => change(task.id, { isOn })} /> },
    {
      id: 'bills',
      title: 'Billable',
      align: 'right',
      width: '84px',
      cell: (task) => task.isOn && <Toggle bare label={`${task.name} is billable`} checked={task.bills} onChange={(bills) => change(task.id, { bills })} />,
    },
    {
      id: 'rate',
      title: 'Rate an hour',
      align: 'right',
      width: '136px',
      stacks: true,
      cell: (task) => (!task.isOn ? null : task.bills ? <MoneyField bare label={`Rate for ${task.name}`} value={task.rate} onChange={(rate) => change(task.id, { rate })} /> : '–'),
    },
    {
      id: 'hours',
      title: 'Hours',
      align: 'right',
      width: '112px',
      stacks: true,
      cell: (task) =>
        task.isOn ? <DurationField bare="table" format="decimal" placeholder="none" max={360_000_000} label={`Hours for ${task.name}`} value={task.seconds} onChange={(seconds) => change(task.id, { seconds })} /> : null,
      total: '20.00',
    },
  ]
  return (
    <Part title="DataTable, fields on a second line">
      <DataTable label="Tasks" columns={columns} rows={tasks} rowKey={(task) => task.id} totalTitle="Total budget" sticky={false} />
    </Part>
  )
}

/**
 * The select in its states: chosen, empty, with search, with a problem and switched off.
 */
function Selects() {
  const [terms, setTerms] = useState<number | null>(30)
  const [country, setCountry] = useState<string | null>(null)
  return (
    <Part title="SelectField" isList>
      <SelectField label="Terms" value={terms} onChange={setTerms} options={TERMS} />
      <SelectField label="Country" value={country} onChange={setCountry} options={COUNTRIES} placeholder="Choose a country" />
      <SelectField label="Search" value={country} onChange={setCountry} options={COUNTRIES} placeholder="Type a country" searchable hint="Capitals and accents do not count." />
      <SelectField label="Terms" value={null} onChange={setTerms} options={TERMS} problem="Choose when it is due." />
      <SelectField label="Terms" value={terms} onChange={setTerms} options={TERMS} disabled />
    </Part>
  )
}

/**
 * The number fields, with what each one last reported under them.
 */
function Numbers() {
  const cents = useCents()
  const [rate, setRate] = useState<number | null>(9500)
  const [tax, setTax] = useState<number | null>(8.25)
  const [hours, setHours] = useState<number | null>(10)
  const [day, setDay] = useState<number | null>(null)
  const [credit, setCredit] = useState<number | null>(-5000)
  return (
    <div>
      <Part title="MoneyField, PercentField, NumberField" isList>
        <MoneyField label="Rate" value={rate} onChange={setRate} suffix="an hour" />
        <PercentField label="Tax" value={tax} onChange={setTax} />
        <NumberField label="Warn at" value={hours} onChange={setHours} suffix="hours" min={0} />
        <NumberField label="Day" value={day} onChange={setDay} min={1} max={31} placeholder="1 to 31" hint="The day of the month." />
        <MoneyField label="Credit" value={credit} onChange={setCredit} allowsNegative />
        <MoneyField label="Locked" value={120000} onChange={() => {}} disabled />
      </Part>
      <p className="t-meta mt-2.5 text-ink2 break-all" data-testid="reported">
        {JSON.stringify({ rate, tax, hours, day, credit })}
        {rate !== null && ` · ${cents(rate)}`}
      </p>
    </div>
  )
}

/**
 * Every kind of field with the wide label.
 */
function WideLabels() {
  const [terms, setTerms] = useState<number | null>(30)
  const [number, setNumber] = useState('HS-0042')
  const [day, setDay] = useState('2026-12-30')
  const [end, setEnd] = useState('')
  const [note, setNote] = useState('')
  const [deposit, setDeposit] = useState<number | null>(null)
  return (
    <Part title="FieldRow with wide labels" isList>
      <SelectField label="Payment terms" value={terms} onChange={setTerms} options={TERMS} labelWidth="wide" />
      <TextField label="Invoice number" value={number} onChange={setNumber} hint="The last one was HS-0041." labelWidth="wide" />
      <DateField label="Invoice date" value={day} onChange={setDay} labelWidth="wide" />
      <DateField label="Ends" value={end} onChange={setEnd} canBeBlank placeholder="Not set" hint="For your own planning." labelWidth="wide" />
      <PickerRow label="Client" value="Acme Studio" onClick={() => {}} labelWidth="wide" />
      <MoneyField label="First deposit" value={deposit} onChange={setDeposit} placeholder="None" labelWidth="wide" />
      <NoteField label="Note to client" value={note} onChange={setNote} placeholder="Thank you for your business" labelWidth="wide" />
    </Part>
  )
}

/**
 * Controls that stand in a row without a label of their own, and a row that opens more rows.
 */
function InRows() {
  const [name, setName] = useState('')
  const [isOn, setIsOn] = useState(true)
  const [isOpen, setIsOpen] = useState(false)
  const [fax, setFax] = useState('')
  const [rate, setRate] = useState<number | null>(12000)
  const [budget, setBudget] = useState<number | null>(null)
  return (
    <Part title="Bare fields, Disclosure" isList>
      <div className="flex items-start gap-4">
        <TextField bare label="First name" kind="name" autoComplete="off" value={name} onChange={setName} className="flex-1" />
        <TextField bare label="Email" kind="email" autoComplete="off" value="lee@" onChange={() => {}} problem="This email address does not look right." className="flex-1" />
        <Toggle bare label="Gets invoices" checked={isOn} onChange={setIsOn} />
      </div>
      <div className="flex items-start justify-end gap-4">
        <div className="w-[110px]">
          <MoneyField bare label="Rate an hour" value={rate} onChange={setRate} />
        </div>
        <div className="w-[110px]">
          <MoneyField bare label="Price" placeholder="none" value={budget} onChange={setBudget} />
        </div>
        <div className="w-[110px]">
          <MoneyField bare label="Discount" value={null} onChange={() => {}} problem="This is too much." />
        </div>
      </div>
      <Disclosure title="More details" detail="2 fields" open={isOpen} onToggle={() => setIsOpen((was) => !was)}>
        <TextField label="Fax" kind="tel" autoComplete="off" value={fax} onChange={setFax} />
        <TextField label="Account no." value="A-1" onChange={() => {}} />
      </Disclosure>
    </Part>
  )
}

/**
 * The switch and the two looks of one choice.
 */
function Choices() {
  const [warns, setWarns] = useState(true)
  const [restarts, setRestarts] = useState(false)
  const [rate, setRate] = useState<'project' | 'task'>('project')
  const [amount, setAmount] = useState<number | null>(9500)
  const [billing, setBilling] = useState<'hourly' | 'fixed' | 'none'>('hourly')
  return (
    <>
      <Part title="Toggle" isList>
        <Toggle label="Email me at 80% of the budget" detail="Once for each budget" checked={warns} onChange={setWarns} />
        <Toggle label="Budget starts over every month" checked={restarts} onChange={setRestarts} />
        <Toggle label="Switched off by something else" checked={false} onChange={() => {}} disabled />
        <Toggle label="Refused by the server" checked onChange={() => {}} problem="This client has projects or invoices, so it stays a client." />
      </Part>
      <Part title="RadioGroup" isList>
        <RadioGroup
          label="Rate"
          value={rate}
          onChange={setRate}
          options={[
            {
              value: 'project',
              label: 'One rate for the project',
              detail: 'Every hour costs the client the same',
              below: rate === 'project' && <MoneyField label="Amount" value={amount} onChange={setAmount} suffix="an hour" />,
            },
            { value: 'task', label: 'A rate for each task', detail: 'Design and meetings can cost different amounts' },
          ]}
        />
      </Part>
      <Part title={'RadioGroup, look "cards"'} isList>
        <RadioGroup
          label="How do you bill this project?"
          look="cards"
          value={billing}
          onChange={setBilling}
          options={[
            { value: 'hourly', label: 'Hourly', detail: 'Bill the hours you track at a rate.' },
            { value: 'fixed', label: 'Fixed fee', detail: 'One price, whatever the hours.' },
            { value: 'none', label: 'Not billed', detail: 'Your own work, or a favor.' },
          ]}
        />
      </Part>
      <Part title="RadioGroup with a problem" isList>
        <RadioGroup
          label="Who pays the card fee?"
          value={null}
          onChange={() => {}}
          problem="Choose one."
          options={[
            { value: 'me', label: 'I do' },
            { value: 'customer', label: 'The customer', detail: 'Not possible yet', disabled: true },
          ]}
        />
      </Part>
    </>
  )
}

/**
 * A sheet with a menu and two lists in it, to see that Escape closes them and not the sheet.
 */
function InSheet() {
  const [isOpen, setIsOpen] = useState(false)
  const [terms, setTerms] = useState<number | null>(30)
  const [country, setCountry] = useState<string | null>('Canada')
  return (
    <Part title="Inside a sheet">
      <Pill className="mt-2" onClick={() => setIsOpen(true)}>
        Open a sheet
      </Pill>
      {isOpen && (
        <Sheet label="New project" onClose={() => setIsOpen(false)}>
          <Screen title="New project" bottom={<Pill variant="main" size="big" onClick={() => setIsOpen(false)}>Save</Pill>}>
            <RuledStack>
              <SelectField label="Terms" value={terms} onChange={setTerms} options={TERMS} />
              <SelectField label="Country" value={country} onChange={setCountry} options={COUNTRIES} searchable />
            </RuledStack>
            <Menu label="More for the new project" items={menuItems(() => {})} />
          </Screen>
        </Sheet>
      )}
    </Part>
  )
}
