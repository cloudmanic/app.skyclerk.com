//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AddDot, Blob, HandNote, Looped, Marked, PenArrow, PenLoop, PenSign, PenUnderline, Swipe, SWIPE_SHAPE, type PenSignKind } from './pen'

/** Returns the pen strokes drawn inside a container, as the paths' `d` values. */
function strokes(container: HTMLElement): string[] {
  return [...container.querySelectorAll('path')].map((path) => path.getAttribute('d') ?? '')
}

/** Returns every number written in a path, so a test can check that the path is drawn inside its box. */
function numbersIn(path: string): number[] {
  return (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)
}

describe('Swipe', () => {
  it('is a picture only, hidden from screen readers', () => {
    const { container } = render(<Swipe />)
    const swipe = container.firstElementChild as HTMLElement
    expect(swipe).toHaveAttribute('aria-hidden', 'true')
    expect(swipe).toBeEmptyDOMElement()
  })

  it('is highlighter yellow unless a colour is given', () => {
    const { container, rerender } = render(<Swipe />)
    expect((container.firstElementChild as HTMLElement).style.backgroundColor).toBe('var(--sun)')
    rerender(<Swipe color="var(--blush)" />)
    expect((container.firstElementChild as HTMLElement).style.backgroundColor).toBe('var(--blush)')
  })

  it('is cut to the shape of one pass of a highlighter', () => {
    expect(SWIPE_SHAPE.startsWith('polygon(')).toBe(true)
    const { container } = render(<Swipe style={{ width: 40 }} />)
    const swipe = container.firstElementChild as HTMLElement
    expect(swipe.style.clipPath).toContain('polygon(')
    expect(swipe.style.width).toBe('40px')
  })
})

describe('Marked', () => {
  it('shows its words with a swipe behind them', () => {
    const { container } = render(<Marked>Profit</Marked>)
    expect(screen.getByText('Profit')).toBeInTheDocument()
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(1)
  })

  it('shows the words without a swipe when it is off', () => {
    const { container } = render(<Marked on={false}>Income</Marked>)
    expect(screen.getByText('Income')).toBeInTheDocument()
    expect(container.querySelector('[aria-hidden="true"]')).toBeNull()
  })

  it('reaches past the words by the outset and is turned a little', () => {
    const { container } = render(
      <Marked outset={5} turn={2} color="var(--tag)">
        Open
      </Marked>,
    )
    const swipe = container.querySelector('[aria-hidden="true"]') as HTMLElement
    expect(swipe.style.left).toBe('-5px')
    expect(swipe.style.right).toBe('-5px')
    expect(swipe.style.rotate).toBe('2deg')
    expect(swipe.style.backgroundColor).toBe('var(--tag)')
  })
})

describe('PenLoop and Looped', () => {
  it('draws the loop in four strokes that stretch to the box', () => {
    const { container } = render(<PenLoop />)
    const svg = container.querySelector('svg')
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg).toHaveAttribute('preserveAspectRatio', 'none')
    expect(strokes(container)).toHaveLength(4)
  })

  it('presses harder when given more weight', () => {
    /** Returns the stroke widths of the loop on screen. */
    const widths = (container: HTMLElement) => [...container.querySelectorAll('path')].map((path) => Number(path.getAttribute('stroke-width')))
    const light = render(<PenLoop weight={1} />)
    const heavy = render(<PenLoop weight={2} />)
    expect(widths(heavy.container)).toEqual(widths(light.container).map((width) => width * 2))
  })

  it('draws in pen blue unless a colour is given', () => {
    const { container, rerender } = render(<PenLoop />)
    expect(container.querySelector('svg')).toHaveAttribute('stroke', 'var(--pen)')
    rerender(<PenLoop color="var(--sun)" />)
    expect(container.querySelector('svg')).toHaveAttribute('stroke', 'var(--sun)')
  })

  it('circles its content when on', () => {
    const { container } = render(<Looped>29</Looped>)
    expect(screen.getByText('29')).toBeInTheDocument()
    expect(container.querySelector('svg')).not.toBeNull()
  })

  it('leaves its content alone when off', () => {
    const { container } = render(<Looped on={false}>29</Looped>)
    expect(screen.getByText('29')).toBeInTheDocument()
    expect(container.querySelector('svg')).toBeNull()
  })

  it('reaches past its content by the outset', () => {
    const { container } = render(<Looped outset={4}>29</Looped>)
    expect(container.querySelector<HTMLElement>(':has(> svg)')?.style.inset).toBe('-4px')
  })
})

describe('PenArrow', () => {
  it('draws a shaft and a head inside its box, hidden from screen readers', () => {
    const { container } = render(<PenArrow width={28} height={16} from={[0.07, 0.56]} bend={[0.43, 0.31]} to={[0.86, 0.5]} />)
    const svg = container.querySelector('svg')
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg).toHaveAttribute('width', '28')
    expect(svg).toHaveAttribute('height', '16')
    expect(svg).toHaveAttribute('viewBox', '0 0 28 16')
    expect(strokes(container)).toHaveLength(2)
  })

  it('starts where it is told and points where it is told', () => {
    const { container } = render(<PenArrow width={100} height={50} from={[0.1, 0.5]} bend={[0.5, 0.2]} to={[0.9, 0.6]} />)
    const [shaft, head] = strokes(container)
    expect(shaft).toBe('M10.0 25.0 Q50.0 10.0 90.0 30.0')
    // The two flicks of the head meet at the point of the arrow.
    expect(head).toContain('L90.0 30.0 L')
  })

  it('draws the head behind the point, on both sides of the shaft', () => {
    const { container } = render(<PenArrow width={100} height={40} from={[0, 0.5]} bend={[0.5, 0.5]} to={[1, 0.5]} />)
    const [x1, y1, , , x2, y2] = numbersIn(strokes(container)[1])
    expect(x1).toBeLessThan(100)
    expect(x2).toBeLessThan(100)
    expect(Math.sign(y1 - 20)).toBe(-Math.sign(y2 - 20))
  })
})

describe('PenUnderline', () => {
  it('draws two strokes as wide as asked', () => {
    const { container } = render(<PenUnderline width={50} />)
    expect(container.querySelector('svg')).toHaveAttribute('width', '50')
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    const drawn = strokes(container)
    expect(drawn).toHaveLength(2)
    for (const stroke of drawn) expect(Math.max(...numbersIn(stroke))).toBeLessThanOrEqual(50)
  })

  it('has a width of its own when none is given', () => {
    const { container } = render(<PenUnderline />)
    expect(container.querySelector('svg')).toHaveAttribute('width', '36')
  })
})

describe('PenSign', () => {
  it.each<[PenSignKind, number]>([
    ['tick', 2],
    ['cross', 2],
    ['wait', 2],
    ['tally', 3],
  ])('draws a %s in %d strokes', (kind, count) => {
    const { container } = render(<PenSign kind={kind} />)
    expect(strokes(container)).toHaveLength(count)
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('draws each mark differently', () => {
    const drawn = (['tick', 'cross', 'wait', 'tally'] as const).map((kind) => strokes(render(<PenSign kind={kind} />).container).join(' '))
    expect(new Set(drawn).size).toBe(4)
  })

  it('fits the square it is given, in the colour it is given', () => {
    const { container } = render(<PenSign kind="tick" size={18} color="var(--sun)" />)
    const svg = container.querySelector('svg')
    expect(svg).toHaveAttribute('width', '18')
    expect(svg).toHaveAttribute('height', '18')
    expect(svg).toHaveAttribute('stroke', 'var(--sun)')
  })
})

describe('Blob and AddDot', () => {
  it('draws the dot at its size with what it is given in the middle', () => {
    const { container } = render(
      <Blob size={36}>
        <b>+</b>
      </Blob>,
    )
    const blob = container.firstElementChild as HTMLElement
    expect(blob).toHaveAttribute('aria-hidden', 'true')
    expect(blob.style.width).toBe('36px')
    expect(blob.style.height).toBe('36px')
    expect(blob).toHaveTextContent('+')
  })

  it('is yellow with no ring unless told otherwise', () => {
    const { container, rerender } = render(<Blob size={36} />)
    expect(container.querySelector('path')).toHaveAttribute('fill', 'var(--sun)')
    expect(container.querySelector('path')).toHaveAttribute('stroke-width', '0')
    rerender(<Blob size={36} color="var(--leaf)" ring="var(--nav)" />)
    expect(container.querySelector('path')).toHaveAttribute('fill', 'var(--leaf)')
    expect(container.querySelector('path')).toHaveAttribute('stroke', 'var(--nav)')
    expect(Number(container.querySelector('path')?.getAttribute('stroke-width'))).toBeGreaterThan(0)
  })

  it('draws a plus on the Add dot, and a minus when asked', () => {
    /** Returns the sign drawn on the dot: the last path inside it. */
    const sign = (container: HTMLElement) => strokes(container).at(-1) ?? ''
    const plus = render(<AddDot />)
    const minus = render(<AddDot minus />)
    // A plus has an upright stroke; a minus has only the level one.
    expect(sign(plus.container)).toMatch(/H.*V/)
    expect(sign(minus.container)).toMatch(/H/)
    expect(sign(minus.container)).not.toMatch(/V/)
  })

  it('scales the Add dot and its sign together', () => {
    const small = render(<AddDot size={26} />)
    const big = render(<AddDot size={60} />)
    expect((small.container.firstElementChild as HTMLElement).style.width).toBe('26px')
    expect((big.container.firstElementChild as HTMLElement).style.width).toBe('60px')
    /** Returns the width of the sign's own drawing. */
    const signWidth = (container: HTMLElement) => Number(container.querySelectorAll('svg')[1].getAttribute('width'))
    expect(signWidth(big.container)).toBeGreaterThan(signWidth(small.container))
  })
})

describe('HandNote', () => {
  it('shows its words, readable by everyone', () => {
    render(<HandNote>best month</HandNote>)
    const note = screen.getByText('best month')
    expect(note).not.toHaveAttribute('aria-hidden')
  })

  it('is written in pen blue and turned a little, unless told otherwise', () => {
    const { rerender } = render(<HandNote>today</HandNote>)
    expect(screen.getByText('today').style.color).toBe('var(--pen)')
    expect(screen.getByText('today').style.rotate).toBe('-4deg')
    rerender(
      <HandNote turn={3} color="var(--out)" small>
        today
      </HandNote>,
    )
    expect(screen.getByText('today').style.color).toBe('var(--out)')
    expect(screen.getByText('today').style.rotate).toBe('3deg')
  })
})
