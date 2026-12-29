//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { splitMoney } from '../../lib/money'

/**
 * Estimates how wide a figure is drawn, in units of its own digit height. Digits sit in cells of one width,
 * the cents are raised and small, and the swipe behind the figure reaches a little past both ends.
 */
export function figureWidth(text: string): number {
  const parts = splitMoney(text)
  const cell = (piece: string) => [...piece].reduce((sum, character) => sum + (/\d/.test(character) ? 0.62 : /[.,\s'’]/.test(character) ? 0.3 : 0.6), 0)
  return cell(parts.whole) + cell(parts.cents) * 0.39 + cell(parts.symbol) + 0.4
}

/**
 * Returns the CSS size for a figure that must fit the column it stands in: as big as allowed, and smaller
 * when the amount has more digits than the column has room for. The column must be a size container.
 */
export function figureSize(text: string, max: number, min: number = 30): string {
  return `clamp(${min}px, calc(100cqw / ${figureWidth(text).toFixed(2)}), ${max}px)`
}
