//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, fireEvent, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RepriceResult } from '../../api/projects'
import { fail, json, mockServer, type Handler } from '../../test/server'
import { at } from '../more/testData'
import { renderPart, saved } from './formTesting'
import { changeTask, chooseType, withNumber, type ProjectDraft } from './projectDraft'
import { COUNT_DELAY, RepriceFields } from './RepriceFields'
import type { ProjectForm } from './useProjectForm'

const REPRICE = `POST ${at('/projects/41/reprice')}`
const RESULT: RepriceResult = { entries: 14, difference_cents: 42000, skipped: { invoiced: 0, locked: 0 } }

/** Keeps what was chosen, as the screen does. */
function Held({ form }: { form: ProjectForm }) {
  const [choice, setChoice] = useState({ isOn: false, from: '2027-01-04' })
  return <RepriceFields form={form} projectId={41} choice={choice} onChange={setChoice} />
}

/** Draws the block for a project, with the answer of the server. */
function draw(answer: Handler, start: ProjectDraft = saved()) {
  const server = mockServer({ [REPRICE]: answer })
  return { server, ...renderPart(start, (form) => <Held form={form} />) }
}

/** Presses the switch. `userEvent` would wait for the clock that these tests hold still. */
const turnOn = () => fireEvent.click(screen.getByRole('switch', { name: 'Also change time you have not billed yet' }))

/** Lets time pass, with the answers that come in it. */
const wait = (ms: number = COUNT_DELAY) => act(() => vi.advanceTimersByTimeAsync(ms))

describe('RepriceFields', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2027, 0, 20, 12))
  })
  afterEach(() => vi.useRealTimers())

  it('is off at first, and asks for nothing then', async () => {
    const { server } = draw(json(RESULT))
    await wait(2000)
    expect(screen.queryByLabelText('From')).toBeNull()
    expect(server.requests).toHaveLength(0)
  })

  it('counts with the values on screen, a moment after the last change', async () => {
    const { server, form } = draw(json(RESULT))
    turnOn()
    expect(screen.getByRole('status')).toHaveTextContent('Counting…')
    await wait(COUNT_DELAY - 1)
    act(() => form().change((now) => withNumber(now, 'rate', 10500)))
    await wait(COUNT_DELAY - 1)
    expect(server.requests).toHaveLength(0)
    await wait(1)
    expect(server.requests.map((request) => request.body)).toEqual([
      {
        from: '2027-01-04',
        preview: true,
        type: 'time_materials',
        bill_by: 'project',
        rate_cents: 10500,
        tasks: [
          { task_id: 31, billable: true, rate_cents: 12000 },
          { task_id: 32, billable: true, rate_cents: 0 },
        ],
        members: [],
      },
    ])
    expect(screen.getByRole('status')).toHaveTextContent(/^14 entries, \+\$420\.00$/)
    expect(screen.getByText('+$420.00')).toHaveClass('text-in')
    // The old figure is not about the newest rate.
    act(() => form().change((now) => withNumber(now, 'rate', 11000)))
    expect(screen.getByRole('status')).toHaveTextContent(/^Counting…$/)
  })

  it('throws an answer for older values away', async () => {
    const answers: Array<(result: RepriceResult) => void> = []
    const { form } = draw(() => new Promise((resolve) => answers.push((result) => resolve({ body: result }))))
    turnOn()
    await wait()
    act(() => form().change((now) => withNumber(now, 'rate', 10500)))
    await wait()
    expect(answers).toHaveLength(2)
    answers[1]({ ...RESULT, entries: 2 })
    await wait(0)
    answers[0]({ ...RESULT, entries: 99 })
    await wait(0)
    expect(screen.getByRole('status')).toHaveTextContent('2 entries')
  })

  it('sends a day that is cleared as all time', async () => {
    const { server } = draw(json({ ...RESULT, entries: 0 }))
    turnOn()
    expect(screen.getByText('Mon, Jan 4, 2027')).toBeInTheDocument()
    await wait()
    expect(screen.getByRole('status')).toHaveTextContent('No unbilled time to change since Jan 4.')
    fireEvent.click(screen.getByRole('button', { name: 'Clear From' }))
    expect(screen.getByText('The beginning')).toBeInTheDocument()
    await wait()
    expect(server.requests.at(-1)?.body).toMatchObject({ from: '' })
    expect(screen.getByRole('status')).toHaveTextContent(/^No unbilled time to change\.$/)
  })

  it.each<[string, Partial<RepriceResult>, string]>([
    ['less', { difference_cents: -5000 }, '14 entries, \u2212$50.00'],
    ['the same', { difference_cents: 0 }, '14 entries, no change in value'],
    ['one entry', { entries: 1 }, '1 entry, +$420.00'],
    ['some on invoices', { skipped: { invoiced: 12, locked: 3 } }, '14 entries, +$420.0012 on invoices stay as they are. 3 locked entries stay as they are.'],
    ['one on an invoice and one locked', { skipped: { invoiced: 1, locked: 1 } }, '14 entries, +$420.001 on an invoice stays as it is. 1 locked entry stays as it is.'],
  ])('says what happens with %s', async (_, part, text) => {
    draw(json({ ...RESULT, ...part }))
    turnOn()
    await wait()
    expect(screen.getByRole('status').textContent).toBe(text)
  })

  it('leaves the amount out for a fixed fee', async () => {
    draw(json(RESULT), chooseType(saved(), 'fixed_fee'))
    turnOn()
    await wait()
    expect(screen.getByRole('status').textContent).toBe('14 entries')
  })

  it('says that it could not count, which stops nothing', async () => {
    draw(fail('Busy.', 500))
    turnOn()
    await wait()
    expect(screen.getByRole('status')).toHaveTextContent('We could not count them. You can still save.')
  })

  it('asks for nothing while a rate is wrong or no task is ticked', async () => {
    const { server, form } = draw(json(RESULT), withNumber(saved(), 'rate', -5))
    turnOn()
    await wait(2000)
    act(() => form().change((now) => changeTask(changeTask(withNumber(now, 'rate', 5), 31, { isOn: false }), 32, { isOn: false })))
    await wait(2000)
    expect(server.requests).toHaveLength(0)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })
})
