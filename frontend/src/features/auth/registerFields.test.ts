//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { defaultCompany, firstProblem, looksLikeEmail, registerProblems, type RegisterFields } from './registerFields'

const GOOD: RegisterFields = { first: 'Jane', last: 'Baker', email: 'jane@example.com', password: 'secret-1', confirm: 'secret-1', company: '' }

describe('registerProblems', () => {
  it('finds nothing wrong with a full form', () => {
    expect(registerProblems(GOOD)).toEqual({})
  })

  it('asks for every empty field at once', () => {
    expect(registerProblems({ first: ' ', last: '', email: '  ', password: '', confirm: '', company: '' })).toEqual({
      first: 'Please provide your first name.',
      last: 'Please provide your last name.',
      email: 'Please provide an email.',
      password: 'Please choose a password.',
    })
  })

  it('refuses an email without the shape of one', () => {
    expect(registerProblems({ ...GOOD, email: 'jane.example.com' }).email).toBe('That does not look like an email address.')
    expect(registerProblems({ ...GOOD, email: ' jane@example.com ' }).email).toBeUndefined()
  })

  it('refuses a password the server would refuse', () => {
    expect(registerProblems({ ...GOOD, password: '12345', confirm: '12345' })).toEqual({ password: 'Your password needs at least 6 characters.' })
  })

  it('compares the passwords only once the first is long enough', () => {
    expect(registerProblems({ ...GOOD, confirm: 'secret-2' })).toEqual({ confirm: 'Your passwords did not match each other.' })
    expect(registerProblems({ ...GOOD, password: '123', confirm: '456' }).confirm).toBeUndefined()
  })

  it('never asks for a company', () => {
    expect(registerProblems({ ...GOOD, company: '' })).toEqual({})
  })
})

describe('firstProblem', () => {
  it('returns the field nearest the top of the form', () => {
    expect(firstProblem({ confirm: 'x', last: 'y' })).toBe('last')
    expect(firstProblem({})).toBeNull()
  })
})

describe('looksLikeEmail', () => {
  it('accepts addresses and refuses slips', () => {
    expect(looksLikeEmail('jane+books@example.co.uk')).toBe(true)
    expect(looksLikeEmail('jane@example')).toBe(false)
    expect(looksLikeEmail('jane @example.com')).toBe(false)
    expect(looksLikeEmail('@example.com')).toBe(false)
  })
})

describe('defaultCompany', () => {
  it('names the business after the person, as the server does', () => {
    expect(defaultCompany(' Jane ')).toBe("Jane's Skyclerk")
    expect(defaultCompany('')).toBe('')
  })
})
