//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { readInvite } from './invite'

describe('readInvite', () => {
  it('reads nothing from an address without a query', () => {
    expect(readInvite('')).toEqual({ email: '', first: '', last: '', token: '' })
    expect(readInvite('?')).toEqual({ email: '', first: '', last: '', token: '' })
  })

  it('reads the values the server writes without encoding', () => {
    expect(readInvite("?email=jane@example.com&first=Mary Ann&last=O'Brien&token=abc123")).toEqual({
      email: 'jane@example.com',
      first: 'Mary Ann',
      last: "O'Brien",
      token: 'abc123',
    })
  })

  it('decodes what a mail program encoded on the way', () => {
    expect(readInvite('?email=jane%40example.com&first=Mary%20Ann&last=O%27Brien&token=abc%2D123')).toEqual({
      email: 'jane@example.com',
      first: 'Mary Ann',
      last: "O'Brien",
      token: 'abc-123',
    })
  })

  it('keeps a plus in the email and reads it as a space in a name', () => {
    const invite = readInvite('?email=jane+books@example.com&first=Mary+Ann&last=Baker')
    expect(invite.email).toBe('jane+books@example.com')
    expect(invite.first).toBe('Mary Ann')
  })

  it('reads an encoded plus as a plus everywhere', () => {
    const invite = readInvite('?email=jane%2Bbooks@example.com&first=A%2BB')
    expect(invite.email).toBe('jane+books@example.com')
    expect(invite.first).toBe('A+B')
  })

  it('keeps a value with broken encoding as it was typed', () => {
    expect(readInvite('?first=100%&last=Baker').first).toBe('100%')
  })

  it('ignores keys it does not know and pairs without a value', () => {
    expect(readInvite('?utm=x&first&last=Baker&=y')).toEqual({ email: '', first: '', last: 'Baker', token: '' })
  })

  it('takes the first of a repeated key and keeps an equals sign inside a value', () => {
    expect(readInvite('?token=a=b&token=second').token).toBe('a=b')
  })

  it('drops spaces around and inside an email', () => {
    expect(readInvite('?email=%20jane@example.com%20').email).toBe('jane@example.com')
  })
})
