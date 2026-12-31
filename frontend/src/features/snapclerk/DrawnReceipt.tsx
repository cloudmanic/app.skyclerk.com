//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { Marked } from '../../design/pen'

/** How far the teeth of the torn edge reach up, as a share of the paper's height. */
const TOOTH_DEPTH = 4

/**
 * Returns the outline of a sheet of paper torn off at the bottom, in a 100 by 100 box: straight sides and
 * a zigzag bottom edge.
 */
export function tornPaperPath(teeth: number): string {
  const count = Math.max(3, Math.round(teeth))
  const step = 100 / count
  const points = [`M0 ${100 - TOOTH_DEPTH}`, 'L0 0', 'L100 0', `L100 ${100 - TOOTH_DEPTH}`]
  for (let tooth = 0; tooth < count; tooth++) {
    const right = 100 - tooth * step
    // The last tooth ends exactly on the left side; adding up steps would miss it by a hair.
    const left = tooth === count - 1 ? 0 : right - step
    points.push(`L${(right - step / 2).toFixed(2)} 100`, `L${left.toFixed(2)} ${100 - TOOTH_DEPTH}`)
  }
  return `${points.join(' ')} Z`
}

const LINES: Array<[name: string, price: string]> = [
  ['Latte', '4.50'],
  ['Scone', '3.75'],
  ['Sandwich', '6.50'],
]

interface DrawnReceiptProps {
  /** How much bigger than its usual 112 pixels the receipt is drawn. */
  scale?: number
}

/**
 * A paper receipt, big enough to be a picture of its own. It is drawn on white paper in both light and
 * dark mode, because that is what a receipt looks like. The colours are set by the surface, so the
 * receipt is a paper surface of its own that is always light.
 */
export function DrawnReceipt({ scale = 1 }: DrawnReceiptProps) {
  return (
    <span
      aria-hidden="true"
      data-testid="drawn-receipt"
      className="surface-paper scheme-light relative inline-block shrink-0 !bg-transparent font-semibold !text-on-sun"
      style={{ width: 112 * scale, padding: `${12 * scale}px ${10 * scale}px ${18 * scale}px`, fontSize: 9.5 * scale, lineHeight: 1.2 }}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
        <path d={tornPaperPath(12)} fill="var(--sheet)" stroke="var(--ink2)" strokeWidth={1} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="relative flex flex-col" style={{ gap: 5 * scale }}>
        <span className="text-center">BLUEBIRD</span>
        {LINES.map(([name, price]) => (
          <span key={name} className="flex justify-between gap-0.5">
            <span>{name}</span>
            <span>{price}</span>
          </span>
        ))}
        <span className="block h-px bg-ink2" />
        <Marked outset={4} className="font-extrabold">
          <span className="flex justify-between gap-0.5">
            <span>Total</span>
            <span>14.75</span>
          </span>
        </Marked>
      </span>
    </span>
  )
}
