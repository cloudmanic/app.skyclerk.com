//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

/**
 * Returns where to go after sign-in. Only a path inside this app is accepted, so a link someone crafted
 * cannot send a person who just signed in to another site.
 */
export function safeRedirect(target: string | null | undefined, fallback: string = '/'): string {
  if (!target || !target.startsWith('/') || target.startsWith('//') || target.includes('\\')) return fallback
  // A browser drops tabs and line breaks when it reads an address, so "/<tab>/other.site" would read as "//other.site".
  if ([...target].some((letter) => letter < ' ' || letter === '\u007f')) return fallback
  if (/^\/(login|register|forgot-password|forget-password)(\/|\?|$)/.test(target)) return fallback
  return target
}
