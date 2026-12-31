//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import type { Account } from '../../api/types'
import { accountNameProblem, hasProblems, isEmail, newAccountNameProblem, passwordFieldOf, passwordProblems, personFieldOf, personProblems } from './forms'

const ACCOUNTS: Account[] = [
  { id: 1, name: 'Hilltop Bakery', owner_id: 7, locale: 'en-US', currency: 'USD', starred: false },
  { id: 2, name: ' Second Shop ', owner_id: 7, locale: 'en-US', currency: 'USD', starred: false },
]

describe('isEmail', () => {
  it('accepts an address and ignores spaces around it', () => {
    expect(isEmail('jane@example.com')).toBe(true)
    expect(isEmail('  jane+books@example.co.uk ')).toBe(true)
  })

  it('refuses text that cannot be an address', () => {
    for (const text of ['', 'jane', 'jane@', 'jane@example', '@example.com', 'ja ne@example.com', 'jane@@example.com']) expect(isEmail(text)).toBe(false)
  })
})

describe('hasProblems', () => {
  it('is false for a form that passed', () => {
    expect(hasProblems({})).toBe(false)
  })

  it('is true when a field has a message', () => {
    expect(hasProblems({ email: 'Email field is required.' })).toBe(true)
  })
})

describe('accountNameProblem', () => {
  it('passes a normal name', () => {
    expect(accountNameProblem('Hilltop Bakery')).toBeNull()
    expect(accountNameProblem('x'.repeat(50))).toBeNull()
  })

  it('refuses an empty name', () => {
    expect(accountNameProblem('   ')).toBe('Account name can not be empty.')
  })

  it('refuses a name over the limit, counted without the spaces around it', () => {
    expect(accountNameProblem('x'.repeat(51))).toBe('The name is too long.')
    expect(accountNameProblem(` ${'x'.repeat(50)} `)).toBeNull()
  })
})

describe('newAccountNameProblem', () => {
  it('passes a name no other business has', () => {
    expect(newAccountNameProblem('Third Place', ACCOUNTS)).toBeNull()
  })

  it('asks for a name', () => {
    expect(newAccountNameProblem(' ', ACCOUNTS)).toBe('Please enter an account name.')
  })

  it('refuses a name already in use, whatever its case and spaces', () => {
    expect(newAccountNameProblem('hilltop bakery', ACCOUNTS)).toBe('Account name is already in use.')
    expect(newAccountNameProblem('Second Shop', ACCOUNTS)).toBe('Account name is already in use.')
  })

  it('refuses a name that is too long', () => {
    expect(newAccountNameProblem('y'.repeat(51), ACCOUNTS)).toBe('The name is too long.')
  })
})

describe('personProblems', () => {
  it('passes a full form', () => {
    expect(personProblems({ firstName: 'Jane', lastName: 'Baker', email: 'jane@example.com' })).toEqual({})
  })

  it('names every empty field', () => {
    expect(personProblems({ firstName: ' ', lastName: '', email: '' })).toEqual({
      firstName: 'First name field is required.',
      lastName: 'Last name field is required.',
      email: 'Email field is required.',
    })
  })

  it('refuses a bad email in the words of the form that asks', () => {
    expect(personProblems({ firstName: 'Jane', lastName: 'Baker', email: 'jane' })).toEqual({ email: 'Email address is not a valid format.' })
    expect(personProblems({ firstName: 'Jane', lastName: 'Baker', email: 'jane' }, 'Email address is not valid.')).toEqual({ email: 'Email address is not valid.' })
  })
})

describe('personFieldOf', () => {
  it('files the server\'s sentences under their fields', () => {
    expect(personFieldOf('First name field is required.')).toBe('firstName')
    expect(personFieldOf('Last name field is required.')).toBe('lastName')
    expect(personFieldOf('Email already in use.')).toBe('email')
    expect(personFieldOf('Email address is not valid.')).toBe('email')
    expect(personFieldOf('User is already part of this account.')).toBe('email')
  })

  it('leaves anything else for the whole form', () => {
    expect(personFieldOf('User not found.')).toBeNull()
    expect(personFieldOf('Something went wrong. Please try again.')).toBeNull()
  })
})

describe('passwordProblems', () => {
  it('passes a good change', () => {
    expect(passwordProblems({ current: 'old-one', next: 'new-one', confirm: 'new-one' })).toEqual({})
  })

  it('asks for every field', () => {
    expect(passwordProblems({ current: '', next: '', confirm: '' })).toEqual({
      current: 'Please fill out all fields.',
      next: 'Please fill out all fields.',
      confirm: 'Please fill out all fields.',
    })
  })

  it('refuses a short new password', () => {
    expect(passwordProblems({ current: 'old-one', next: '12345', confirm: '12345' })).toEqual({ next: 'Please use at least 6 characters.' })
  })

  it('refuses two new passwords that differ', () => {
    expect(passwordProblems({ current: 'old-one', next: 'new-one', confirm: 'new-two' })).toEqual({ confirm: 'Passwords did not match.' })
  })
})

describe('passwordFieldOf', () => {
  it('files the server\'s sentences under their fields', () => {
    expect(passwordFieldOf('Passwords do not match.')).toBe('confirm')
    expect(passwordFieldOf('The password filed must be at least 6 characters long.')).toBe('next')
    expect(passwordFieldOf('Your current password is not correct.')).toBe('current')
  })

  it('leaves anything else for the whole form', () => {
    expect(passwordFieldOf('Unable to change your password. Please email help@skyclerk.com.')).toBeNull()
  })
})
