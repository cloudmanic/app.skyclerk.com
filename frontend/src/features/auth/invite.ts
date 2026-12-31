//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

/** What an invite email's link carries to the sign-up form. */
export interface Invite {
  email: string
  first: string
  last: string
  /** The invite's code. Empty for a normal sign-up. */
  token: string
}

/**
 * Decodes one value of a query string. A value that is not valid encoding is kept as it was typed,
 * so a stray percent sign cannot break the form.
 */
function decode(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/**
 * Reads one key from a raw query string. The first match wins.
 */
function rawValue(search: string, key: string): string {
  for (const pair of search.replace(/^\?/, '').split('&')) {
    const cut = pair.indexOf('=')
    if (cut > 0 && decode(pair.slice(0, cut)) === key) return pair.slice(cut + 1)
  }
  return ''
}

/**
 * Reads the invite out of the sign-up address. The server writes the values into the link without
 * encoding them, and mail programs encode some characters on the way, so both forms must read the same.
 * A plus sign stays a plus in the email, where it is common ("jane+books@example.com"), and is a space in a name.
 */
export function readInvite(search: string): Invite {
  return {
    email: decode(rawValue(search, 'email')).replace(/\s+/g, ''),
    first: decode(rawValue(search, 'first').replace(/\+/g, ' ')).trim(),
    last: decode(rawValue(search, 'last').replace(/\+/g, ' ')).trim(),
    token: decode(rawValue(search, 'token')).trim(),
  }
}
