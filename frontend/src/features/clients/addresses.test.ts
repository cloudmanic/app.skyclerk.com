//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { clientAddress, contactAddress, formAddress, listAddress, listQuery, newContactAddress, readTab } from './addresses'

/** Reads a query the way a screen gets it. */
const at = (query: string) => new URLSearchParams(query)

describe('readTab', () => {
  it.each([
    ['', 'clients'],
    ['tab=everyone', 'everyone'],
    ['tab=archived', 'archived'],
    ['tab=clients', 'clients'],
    ['tab=nope', 'clients'],
  ])('reads %j as %s', (query, tab) => {
    expect(readTab(at(query))).toBe(tab)
  })
})

describe('listQuery', () => {
  it('keeps the tab and the search, and leaves out everything else', () => {
    expect(listQuery(at(''))).toBe('')
    expect(listQuery(at('tab=clients&search=%20%20'))).toBe('')
    expect(listQuery(at('search=a%26b&kind=contact'))).toBe('?search=a%26b')
    expect(listQuery(at('search=acme&tab=archived'))).toBe('?tab=archived&search=acme')
  })

  it('can be written for another tab', () => {
    expect(listQuery(at('search=acme'), 'everyone')).toBe('?tab=everyone&search=acme')
    expect(listQuery(at('tab=everyone'), 'clients')).toBe('')
  })
})

describe('the addresses', () => {
  it('lead back to the same tab and search', () => {
    const params = at('tab=everyone&search=acme')
    expect(listAddress(params)).toBe('/settings/clients?tab=everyone&search=acme')
    expect(formAddress(5, params)).toBe('/settings/clients/5?tab=everyone&search=acme')
    expect(clientAddress(5, params)).toBe('/clients/5?tab=everyone&search=acme')
  })

  it('open a client on its page and anybody else in the form', () => {
    expect(contactAddress({ id: 12, is_client: true }, at(''))).toBe('/clients/12')
    expect(contactAddress({ id: 13, is_client: false }, at(''))).toBe('/settings/clients/13')
    expect(contactAddress({ id: 14 }, at(''))).toBe('/settings/clients/14')
  })

  it('start somebody new as a plain contact only from the list of everyone', () => {
    expect(newContactAddress(at(''))).toBe('/settings/clients/new')
    expect(newContactAddress(at('search=acme'))).toBe('/settings/clients/new?search=acme')
    expect(newContactAddress(at('tab=everyone'))).toBe('/settings/clients/new?kind=contact&tab=everyone')
  })
})
