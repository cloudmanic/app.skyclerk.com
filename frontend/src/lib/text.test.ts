//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { decodeEntities, foldText, fullName, joinWords, plural } from './text'

describe('decodeEntities', () => {
  it.each([
    ['O&#39;Brien', "O'Brien"],
    ['Tom &amp; Jerry', 'Tom & Jerry'],
    ['&lt;b&gt;bold&lt;/b&gt;', '<b>bold</b>'],
    ['&quot;quoted&quot; &apos;too&apos;', '"quoted" \'too\''],
    ['&#34;Acme&#34;', '"Acme"'],
    ['caf&#xE9;', 'café'],
    ['caf&#Xe9;', 'café'],
    ['&AMP;', '&'],
    ['&#128512;', '😀'],
  ])('reads %s as %s', (text, plain) => {
    expect(decodeEntities(text)).toBe(plain)
  })

  it('gives an empty string for nothing', () => {
    expect(decodeEntities(null)).toBe('')
    expect(decodeEntities(undefined)).toBe('')
    expect(decodeEntities('')).toBe('')
  })

  it('leaves alone what it does not know', () => {
    expect(decodeEntities('&nbsp;&bogus;')).toBe('&nbsp;&bogus;')
    expect(decodeEntities('Q&A; R&D')).toBe('Q&A; R&D')
    expect(decodeEntities('5 & 6 < 7')).toBe('5 & 6 < 7')
  })

  it('leaves a code that is no character as it was written', () => {
    expect(decodeEntities('&#0;')).toBe('&#0;')
    expect(decodeEntities('&#1114112;')).toBe('&#1114112;')
    expect(decodeEntities('&#x110000;')).toBe('&#x110000;')
  })

  it('decodes once, so text that was escaped twice does not turn into markup', () => {
    expect(decodeEntities('&amp;lt;script&amp;gt;')).toBe('&lt;script&gt;')
    expect(decodeEntities('&amp;#39;')).toBe('&#39;')
  })
})

describe('fullName', () => {
  it('joins the first and the last name', () => {
    expect(fullName('Jane', 'Baker')).toBe('Jane Baker')
  })

  it('leaves out whichever is missing', () => {
    expect(fullName('Jane', null)).toBe('Jane')
    expect(fullName(undefined, 'Baker')).toBe('Baker')
    expect(fullName('  ', 'Baker')).toBe('Baker')
    expect(fullName(null, undefined)).toBe('')
  })

  it('trims and decodes each name', () => {
    expect(fullName(' Conan ', ' O&#39;Brien ')).toBe("Conan O'Brien")
  })
})

describe('plural', () => {
  it('uses the word for one only for one', () => {
    expect(plural(1, 'entry', 'entries')).toBe('1 entry')
    expect(plural(0, 'entry', 'entries')).toBe('0 entries')
    expect(plural(2, 'entry', 'entries')).toBe('2 entries')
    expect(plural(-1, 'entry', 'entries')).toBe('-1 entries')
  })

  it('adds an s when no word for many is given', () => {
    expect(plural(3, 'receipt')).toBe('3 receipts')
    expect(plural(1, 'receipt')).toBe('1 receipt')
  })

  it('groups the digits of a big count', () => {
    expect(plural(1234, 'entry', 'entries')).toBe('1,234 entries')
  })
})

describe('joinWords', () => {
  it.each([
    [[], ''],
    [['a'], 'a'],
    [['a', 'b'], 'a and b'],
    [['a', 'b', 'c'], 'a, b and c'],
  ])('joins %j the way a sentence does', (words, sentence) => {
    expect(joinWords(words)).toBe(sentence)
  })
})

describe('foldText', () => {
  it('drops accents and capitals, and keeps the rest', () => {
    expect(foldText('São Paulo')).toBe('sao paulo')
    expect(foldText('ÅNGSTRÖM & Søn 12')).toBe('angstrom & søn 12')
    expect(foldText('')).toBe('')
  })
})
