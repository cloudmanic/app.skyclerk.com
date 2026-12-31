//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import type { Contact } from '../../api/types'
import { ApiError } from '../../lib/api'
import { contactDetail, contactFields, contactProblem, contactServerProblem, emailLink, emptyContact, hasDetails, NAME_REQUIRED, personName, phoneLink, websiteLink } from './contactForm'

const FIELD_COUNT = 16

/** A stored contact with every field filled in. */
const FULL_CONTACT: Contact = {
  id: 5,
  account_id: 1,
  name: 'Bluebird Coffee',
  first_name: 'Rita',
  last_name: 'Moreno',
  email: 'rita@bluebird.example',
  avatar_url: 'https://files.example/avatar.png',
  address: '12 Mill Street',
  city: 'Portland',
  state: 'OR',
  zip: '97201',
  phone: '(503) 555-0100',
  fax: '503-555-0199',
  website: 'bluebird.example',
  account_number: 'A-77',
  twitter: '@bluebird',
  facebook: 'bluebirdcoffee',
  linkedin: 'bluebird-coffee',
  country: 'United States',
}

describe('emptyContact', () => {
  it('has every field empty and starts in the United States', () => {
    const fields = emptyContact()
    expect(Object.keys(fields)).toHaveLength(FIELD_COUNT)
    expect(fields.country).toBe('United States')
    expect(Object.entries(fields).filter(([key, value]) => key !== 'country' && value !== '')).toEqual([])
  })
})

describe('contactFields', () => {
  it('copies every field a form can change and nothing else', () => {
    const fields = contactFields(FULL_CONTACT)
    expect(Object.keys(fields)).toHaveLength(FIELD_COUNT)
    expect(fields).not.toHaveProperty('id')
    expect(fields).not.toHaveProperty('avatar_url')
    expect(fields).toMatchObject({ name: 'Bluebird Coffee', fax: '503-555-0199', account_number: 'A-77', linkedin: 'bluebird-coffee', country: 'United States' })
  })

  it('reads a field the server left out as empty, and leaves an empty country empty', () => {
    const fields = contactFields({ id: 6, name: 'Bare' } as Contact)
    expect(fields.first_name).toBe('')
    expect(fields.country).toBe('')
    expect(Object.values(fields).every((value) => typeof value === 'string')).toBe(true)
  })
})

describe('hasDetails', () => {
  it('is false for names alone', () => {
    expect(hasDetails({ ...emptyContact(), country: '', name: 'Acme', first_name: 'A', last_name: 'B' })).toBe(false)
  })

  it('is true once anything else is filled in', () => {
    expect(hasDetails(emptyContact())).toBe(true)
    expect(hasDetails({ ...emptyContact(), country: '', twitter: '@acme' })).toBe(true)
    expect(hasDetails({ ...emptyContact(), country: '', phone: '  ' })).toBe(false)
  })
})

describe('contactProblem', () => {
  it('passes a company, or a first and a last name', () => {
    expect(contactProblem({ ...emptyContact(), name: 'Acme' })).toBeNull()
    expect(contactProblem({ ...emptyContact(), first_name: 'Jane', last_name: 'Doe' })).toBeNull()
  })

  it('refuses no name at all, and half a person', () => {
    expect(contactProblem(emptyContact())).toEqual({ field: 'name', text: NAME_REQUIRED })
    expect(contactProblem({ ...emptyContact(), first_name: 'Jane', last_name: '  ' })).toEqual({ field: 'name', text: NAME_REQUIRED })
    expect(contactProblem({ ...emptyContact(), name: '  ', last_name: 'Doe' })).toEqual({ field: 'name', text: NAME_REQUIRED })
  })
})

describe('contactServerProblem', () => {
  it('shows a clash of company names under the company', () => {
    const error = new ApiError(400, 'Contact name is already in use.', { name: 'Contact name is already in use.' })
    expect(contactServerProblem(error, { ...emptyContact(), name: 'Acme' })).toEqual({ field: 'name', text: 'Contact name is already in use.' })
  })

  it('shows a clash of two people under the last name', () => {
    const error = new ApiError(400, 'x', { name: 'Contact first and last name is already in use.' })
    expect(contactServerProblem(error, { ...emptyContact(), first_name: 'Jane', last_name: 'Doe' })).toEqual({ field: 'last_name', text: 'Contact first and last name is already in use.' })
  })

  it('shows the missing name under the company', () => {
    const error = new ApiError(400, NAME_REQUIRED, { name: NAME_REQUIRED })
    expect(contactServerProblem(error, emptyContact())).toEqual({ field: 'name', text: NAME_REQUIRED })
  })

  it('leaves every other error alone', () => {
    expect(contactServerProblem(new ApiError(400, 'Contact not found.'), emptyContact())).toBeNull()
    expect(contactServerProblem(new ApiError(400, 'x', { email: 'Bad email.' }), emptyContact())).toBeNull()
    expect(contactServerProblem(new Error('boom'), emptyContact())).toBeNull()
  })
})

describe('names and lines', () => {
  it('joins a person\'s name', () => {
    expect(personName({ first_name: 'Rita', last_name: 'Moreno' })).toBe('Rita Moreno')
    expect(personName({ first_name: '', last_name: 'Moreno' })).toBe('Moreno')
  })

  it('shows the person at a company and the email', () => {
    expect(contactDetail(FULL_CONTACT)).toEqual(['Rita Moreno', 'rita@bluebird.example'])
  })

  it('does not repeat a person who is the contact, and falls back to the phone', () => {
    expect(contactDetail({ ...FULL_CONTACT, name: '', email: '' })).toEqual(['(503) 555-0100'])
    expect(contactDetail({ ...FULL_CONTACT, name: '', email: '', phone: '' })).toEqual([])
  })
})

describe('links', () => {
  it('opens a website typed with or without its scheme', () => {
    expect(websiteLink('bluebird.example')).toBe('https://bluebird.example/')
    expect(websiteLink(' http://bluebird.example/menu ')).toBe('http://bluebird.example/menu')
  })

  it('refuses text that is no web address', () => {
    expect(websiteLink('')).toBeNull()
    expect(websiteLink('blue bird')).toBeNull()
    expect(websiteLink('javascript://alert(1)')).toBeNull()
    expect(websiteLink('ftp://bluebird.example')).toBeNull()
  })

  it('calls the digits of a phone number', () => {
    expect(phoneLink('(503) 555-0100')).toBe('tel:5035550100')
    expect(phoneLink('+44 20 7946 0000')).toBe('tel:+442079460000')
    expect(phoneLink('call me')).toBeNull()
    expect(phoneLink('+')).toBeNull()
  })

  it('writes to an email address', () => {
    expect(emailLink(' rita@bluebird.example ')).toBe('mailto:rita@bluebird.example')
    expect(emailLink('rita+books@bluebird.example')).toBe('mailto:rita%2Bbooks@bluebird.example')
    expect(emailLink('rita')).toBeNull()
  })
})
