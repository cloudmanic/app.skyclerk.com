//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

/**
 * Turns HTML entities back into the characters they stand for. The server stores some names escaped, so
 * "O&#39;Brien" must be shown as "O'Brien". The result is plain text for React to draw, never HTML.
 */
export function decodeEntities(text: string | null | undefined): string {
  if (!text) return ''
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] !== '#') return NAMED[code.toLowerCase()] ?? whole
    const point = code[1].toLowerCase() === 'x' ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10)
    return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole
  })
}

/**
 * Joins a first and a last name, leaving out whichever is missing.
 */
export function fullName(first: string | null | undefined, last: string | null | undefined): string {
  return [decodeEntities(first).trim(), decodeEntities(last).trim()].filter(Boolean).join(' ')
}

/**
 * Returns the word for a count: `plural(1, 'entry', 'entries')` is "1 entry".
 */
export function plural(count: number, one: string, many: string = `${one}s`): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`
}

/**
 * Joins words the way a sentence does: "a, b and c".
 */
export function joinWords(words: string[]): string {
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : (words[0] ?? '')
}

/**
 * Returns text without its accents and capitals, so that a search for "sao" finds "São Paulo".
 */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}
