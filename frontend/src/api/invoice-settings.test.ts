//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { track } from '../lib/analytics'
import { signInForTest } from '../test/render'
import { failFields, json, mockServer } from '../test/server'
import { saveInvoiceSettings, useInvoiceSettings, useKeepInvoiceSettings } from './invoice-settings'
import { invoiceSettingsFixture, renderApiHook } from './testing'

vi.mock('../lib/analytics', () => ({ identify: vi.fn(), resetAnalytics: vi.fn(), track: vi.fn() }))

const SETTINGS = '/api/v3/1/invoice-settings'

beforeEach(() => signInForTest())

describe('useInvoiceSettings', () => {
  it('loads the settings of the open business', async () => {
    mockServer({ [`GET ${SETTINGS}`]: json(invoiceSettingsFixture()) })
    const { result } = renderApiHook(() => useInvoiceSettings())
    await waitFor(() => expect(result.current.data?.next_invoice_number).toBe('HS-0043'))
  })

  it('asks for nothing while it is held back', async () => {
    const server = mockServer({ [`GET ${SETTINGS}`]: json(invoiceSettingsFixture()) })
    const { result } = renderApiHook(() => useInvoiceSettings({ enabled: false }))
    await Promise.resolve()
    expect(result.current.fetchStatus).toBe('idle')
    expect(server.calls(`GET ${SETTINGS}`)).toHaveLength(0)
  })
})

describe('saveInvoiceSettings', () => {
  it('sends only what it is given, also a 0, and returns what was stored', async () => {
    const server = mockServer({ [`PUT ${SETTINGS}`]: json(invoiceSettingsFixture({ default_tax_percent: 0 })) })
    expect((await saveInvoiceSettings({ default_tax_percent: 0 })).default_tax_percent).toBe(0)
    expect(server.calls(`PUT ${SETTINGS}`)[0].body).toEqual({ default_tax_percent: 0 })
    expect(track).toHaveBeenCalledWith('invoice-settings-update')
  })

  it('fails with the messages of the server', async () => {
    mockServer({ [`PUT ${SETTINGS}`]: failFields({ next_number: 'Too low.' }) })
    await expect(saveInvoiceSettings({ next_number: 1 })).rejects.toMatchObject({ fields: { next_number: 'Too low.' } })
  })
})

describe('useKeepInvoiceSettings', () => {
  it('shows the reply of a change without loading again', async () => {
    const server = mockServer({ [`GET ${SETTINGS}`]: json(invoiceSettingsFixture()), [`PUT ${SETTINGS}`]: json(invoiceSettingsFixture({ next_invoice_number: 'HS-0050' })) })
    const { result } = renderApiHook(() => ({ settings: useInvoiceSettings(), keep: useKeepInvoiceSettings() }))
    await waitFor(() => expect(result.current.settings.data?.next_invoice_number).toBe('HS-0043'))
    await act(() => result.current.keep(saveInvoiceSettings({ next_number: 50 })))
    await waitFor(() => expect(result.current.settings.data?.next_invoice_number).toBe('HS-0050'))
    expect(server.calls(`GET ${SETTINGS}`)).toHaveLength(1)
  })
})
