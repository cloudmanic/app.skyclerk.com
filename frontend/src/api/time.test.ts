//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccountId } from '../lib/session'
import { signInForTest } from '../test/render'
import { fail, failFields, json, mockServer } from '../test/server'
import { renderApiHook, timeSettingsFixture } from './testing'
import { getTimeSettings, saveTimeSettings, useKeepTimeSettings, useTimeFormat, useTimeSettings } from './time'

vi.mock('../lib/analytics', () => ({ identify: vi.fn(), resetAnalytics: vi.fn(), track: vi.fn() }))

const SETTINGS = '/api/v3/1/time-settings'

beforeEach(() => signInForTest())

describe('useTimeSettings', () => {
  it('loads the settings of the open business', async () => {
    mockServer({ [`GET ${SETTINGS}`]: json(timeSettingsFixture({ time_format: 'decimal' })) })
    const { result } = renderApiHook(() => useTimeSettings())
    await waitFor(() => expect(result.current.data?.time_format).toBe('decimal'))
  })
})

describe('useTimeFormat', () => {
  it('waits for the settings and gives the way the business writes hours', async () => {
    mockServer({ [`GET ${SETTINGS}`]: json(timeSettingsFixture({ time_format: 'decimal' })) })
    const { result } = renderApiHook(() => useTimeFormat())
    expect(result.current.isPending).toBe(true)
    await waitFor(() => expect(result.current).toEqual({ format: 'decimal', isPending: false }))
  })

  it('writes hours and minutes when the settings do not load', async () => {
    mockServer({ [`GET ${SETTINGS}`]: fail('Busy.', 500) })
    const { result } = renderApiHook(() => useTimeFormat())
    await waitFor(() => expect(result.current).toEqual({ format: 'hhmm', isPending: false }))
  })
})

describe('saveTimeSettings', () => {
  it('sends the five settings that can be chosen and nothing else', async () => {
    const server = mockServer({ [`PUT ${SETTINGS}`]: json({ ...timeSettingsFixture(), rounded_entries: 3 }) })
    expect((await saveTimeSettings(timeSettingsFixture({ lock_date: '2027-02-28' }))).rounded_entries).toBe(3)
    expect(server.calls(`PUT ${SETTINGS}`)[0].body).toEqual({ time_format: 'hhmm', rounding_mode: 'none', rounding_minutes: 15, long_timer_enabled: true, long_timer_hours: 10 })
  })

  it('gives the message of each field', async () => {
    mockServer({ [`PUT ${SETTINGS}`]: failFields({ long_timer_hours: 'Type a number from 1 to 23.' }) })
    await expect(saveTimeSettings(timeSettingsFixture({ long_timer_hours: 24 }))).rejects.toMatchObject({ fields: { long_timer_hours: 'Type a number from 1 to 23.' } })
  })
})

describe('useKeepTimeSettings', () => {
  it('shows the reply at once, also over a load that began before the save, and marks the rest of the business as old', async () => {
    const answers: Array<(reply: ReturnType<typeof json>) => void> = []
    const saved = { ...timeSettingsFixture({ rounding_mode: 'up' }), rounded_entries: 4 }
    const server = mockServer({ [`GET ${SETTINGS}`]: json(timeSettingsFixture()), [`PUT ${SETTINGS}`]: json(saved) })
    const { result, client } = renderApiHook(() => ({ settings: useTimeSettings(), keep: useKeepTimeSettings() }))
    await waitFor(() => expect(result.current.settings.data?.rounding_mode).toBe('none'))
    const others = [
      ['account', 1, 'time', 'entries'],
      ['account', 1, 'projects'],
    ]
    for (const key of [...others, ['account', 2, 'time', 'entries']]) client.setQueryData(key, [])

    server.on({ [`GET ${SETTINGS}`]: () => new Promise((resolve) => answers.push(resolve)) })
    act(() => void result.current.settings.refetch())
    await act(() => result.current.keep(saveTimeSettings(timeSettingsFixture({ rounding_mode: 'up' }))))
    await waitFor(() => expect(result.current.settings.data).toEqual(timeSettingsFixture({ rounding_mode: 'up' })))
    answers[0](json(timeSettingsFixture()))
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(result.current.settings.data?.rounding_mode).toBe('up')
    for (const key of others) expect(client.getQueryState(key)?.isInvalidated).toBe(true)
    expect(client.getQueryState(['account', 2, 'time', 'entries'])?.isInvalidated).toBe(false)
  })

  it('stops a load that no screen waits for any more, which would bring the old settings back', async () => {
    let answerOld: (reply: ReturnType<typeof json>) => void = () => {}
    mockServer({ [`GET ${SETTINGS}`]: () => new Promise((resolve) => (answerOld = resolve)), [`PUT ${SETTINGS}`]: json({ ...timeSettingsFixture({ rounding_mode: 'up' }), rounded_entries: 0 }) })
    const { result, client } = renderApiHook(() => useKeepTimeSettings())
    const load = client.fetchQuery({ queryKey: ['account', 1, 'time', 'settings'], queryFn: getTimeSettings }).catch(() => undefined)
    await act(() => result.current(saveTimeSettings(timeSettingsFixture({ rounding_mode: 'up' }))))
    answerOld(json(timeSettingsFixture()))
    await load
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(client.getQueryData(['account', 1, 'time', 'settings'])).toMatchObject({ rounding_mode: 'up' })
  })

  it('keeps the reply with the business it is about, also when another one is open by then', async () => {
    let answer: (reply: ReturnType<typeof json>) => void = () => {}
    mockServer({ [`PUT ${SETTINGS}`]: () => new Promise((resolve) => (answer = resolve)) })
    const { result, client } = renderApiHook(() => useKeepTimeSettings())
    const done = result.current(saveTimeSettings(timeSettingsFixture()))
    act(() => setAccountId(2))
    answer(json({ ...timeSettingsFixture(), rounded_entries: 0 }))
    await done
    expect(client.getQueryData(['account', 1, 'time', 'settings'])).toEqual(timeSettingsFixture())
    expect(client.getQueryData(['account', 2, 'time', 'settings'])).toBeUndefined()
  })
})
