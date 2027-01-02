//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

/**
 * Reads a typed color, such as "#2e6ea5", "2e6ea5" or the short "#26a". Returns it as "#" and six small digits, or
 * null for a text that is no color.
 */
export function readColor(text: string): string | null {
  const found = /^#?([\da-f]{6}|[\da-f]{3})$/i.exec(text.trim())
  if (!found) return null
  const digits = found[1].toLowerCase()
  return `#${digits.length === 3 ? digits.replace(/./g, '$&$&') : digits}`
}

/**
 * Returns how well a color such as "#2e6ea5" can be told from white: 1 for white itself and 21 for black. Small text
 * needs 4.5 and a big title needs 3.
 */
export function contrastWithWhite(color: string): number {
  const [red, green, blue] = [1, 3, 5].map((at) => {
    const part = Number.parseInt(color.slice(at, at + 2), 16) / 255
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  })
  return 1.05 / (0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05)
}
