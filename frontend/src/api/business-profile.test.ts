//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../lib/api'
import { setAccountId } from '../lib/session'
import { signInForTest } from '../test/render'
import { failFields, json, mockServer } from '../test/server'
import { isZoneFromBrowser, MAX_LOGO_BYTES, removeLogo, saveBusinessProfile, setFirstTimeZone, uploadLogo, useBusinessProfile, useKeepBusinessProfile, type BusinessProfileInput } from './business-profile'
import { profileFixture, renderApiHook } from './testing'

vi.mock('../lib/analytics', () => ({ identify: vi.fn(), resetAnalytics: vi.fn(), track: vi.fn() }))

const PROFILE = '/api/v3/1/business-profile'

/** A picture of the given size. Its bytes do not matter here. */
function picture(name = 'logo.png', type = 'image/png', size = 100): File {
  return new File([new Uint8Array(size)], name, { type })
}

beforeEach(() => signInForTest())

describe('useBusinessProfile', () => {
  it('loads the profile of the open business', async () => {
    mockServer({ [`GET ${PROFILE}`]: json(profileFixture()) })
    const { result } = renderApiHook(() => useBusinessProfile())
    await waitFor(() => expect(result.current.data?.tax_id).toBe('EIN 12-3456789'))
  })
})

describe('saveBusinessProfile', () => {
  it('sends the form and returns what was stored', async () => {
    const server = mockServer({ [`PUT ${PROFILE}`]: json(profileFixture({ city: 'Portland' })) })
    const input = { name: 'Hilltop Bakery', city: ' Portland ' } as BusinessProfileInput
    expect((await saveBusinessProfile(input)).city).toBe('Portland')
    expect(server.calls(`PUT ${PROFILE}`)[0].body).toEqual(input)
  })
})

describe('useKeepBusinessProfile', () => {
  it('shows the reply of a change without loading again, also over a load that began before it', async () => {
    let answerOld: (reply: ReturnType<typeof json>) => void = () => {}
    const server = mockServer({ [`GET ${PROFILE}`]: json(profileFixture()), [`DELETE ${PROFILE}/logo`]: json(profileFixture({ city: 'Portland' })) })
    const { result, client } = renderApiHook(() => ({ profile: useBusinessProfile(), keep: useKeepBusinessProfile() }))
    await waitFor(() => expect(result.current.profile.data?.city).toBe('Newberg'))

    server.on({ [`GET ${PROFILE}`]: () => new Promise((resolve) => (answerOld = resolve)) })
    act(() => void result.current.profile.refetch())
    await act(() => result.current.keep(removeLogo()))
    await waitFor(() => expect(result.current.profile.data?.city).toBe('Portland'))
    answerOld(json(profileFixture()))
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(result.current.profile.data?.city).toBe('Portland')
    expect(client.isFetching()).toBe(0)
  })

  it('keeps the reply with the business it is about, also when another one is open by then', async () => {
    let answer: (reply: ReturnType<typeof json>) => void = () => {}
    mockServer({ [`DELETE ${PROFILE}/logo`]: () => new Promise((resolve) => (answer = resolve)) })
    const { result, client } = renderApiHook(() => useKeepBusinessProfile())
    const done = result.current(removeLogo())
    act(() => setAccountId(2))
    answer(json(profileFixture()))
    await done
    expect(client.getQueryData(['account', 1, 'business-profile'])).toMatchObject({ name: 'Hilltop Bakery' })
    expect(client.getQueryData(['account', 2, 'business-profile'])).toBeUndefined()
  })
})

describe('uploadLogo', () => {
  it('sends the picture as a form with the field "file"', async () => {
    const logo = { file_id: 88, name: 'logo.png', type: 'image/png', size: 100, url: 'https://cdn.test/88?sig=1' }
    const server = mockServer({ [`POST ${PROFILE}/logo`]: json(profileFixture({ logo })) })
    const file = picture()
    expect((await uploadLogo(file)).logo).toEqual(logo)
    const body = server.calls(`POST ${PROFILE}/logo`)[0].body as FormData
    expect([...body.keys()]).toEqual(['file'])
    expect((body.get('file') as File).name).toBe('logo.png')
  })

  it.each([
    ['a picture over 5 MB', picture('logo.png', 'image/png', MAX_LOGO_BYTES + 1), 'A logo can be up to 5 MB.'],
    ['another kind of picture', picture('logo.gif', 'image/gif'), 'Choose a PNG or JPEG.'],
  ])('refuses %s without sending it', async (_what, file, message) => {
    const server = mockServer()
    await expect(uploadLogo(file)).rejects.toMatchObject({ message, fields: { file: message } })
    expect(server.requests).toHaveLength(0)
  })

  it('lets the server decide about a file that the browser cannot name the kind of', async () => {
    mockServer({ [`POST ${PROFILE}/logo`]: failFields({ file: 'Choose a PNG or JPEG.' }) })
    await expect(uploadLogo(picture('logo', ''))).rejects.toBeInstanceOf(ApiError)
  })
})

describe('setFirstTimeZone', () => {
  it('remembers that the zone came from this browser until somebody saves the profile', async () => {
    const server = mockServer({ [`POST ${PROFILE}/time-zone`]: json(profileFixture({ time_zone: 'America/Denver' })), [`PUT ${PROFILE}`]: json(profileFixture()) })
    expect(isZoneFromBrowser('America/Denver')).toBe(false)
    await setFirstTimeZone('America/Denver')
    expect(server.calls(`POST ${PROFILE}/time-zone`)[0].body).toEqual({ time_zone: 'America/Denver' })
    expect(isZoneFromBrowser('America/Denver')).toBe(true)
    expect(isZoneFromBrowser('America/New_York')).toBe(false)
    await saveBusinessProfile(profileFixture())
    expect(isZoneFromBrowser('America/Denver')).toBe(false)
  })

  it('does not take the credit when somebody else set another zone first', async () => {
    mockServer({ [`POST ${PROFILE}/time-zone`]: json(profileFixture({ time_zone: 'Europe/Paris' })) })
    await setFirstTimeZone('America/Denver')
    expect(isZoneFromBrowser('America/Denver')).toBe(false)
  })
})
