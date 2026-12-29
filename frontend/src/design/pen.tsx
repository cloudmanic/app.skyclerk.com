//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { CSSProperties, ReactNode } from 'react'
import { cx } from '../lib/cx'

/**
 * The outline of one highlighter pass as a CSS polygon: nearly parallel edges and chisel-cut ends.
 * The ends are sized in em, so a long swipe and a short one are cut by the same pen.
 */
export const SWIPE_SHAPE =
  'polygon(0.2em 14%, 25% 8%, 50% 11%, 72% 7%, 94% 3%, calc(100% - 0.1em) 5%, 100% 30%, calc(100% - 0.15em) 35%, ' +
  'calc(100% - 0.05em) 63%, calc(100% - 0.12em) 82%, calc(100% - 0.22em) 95%, 76% 98%, 55% 93%, 34% 96%, 13% 99%, ' +
  '0.08em 100%, 0 72%, 0.13em 66%)'

interface SwipeProps {
  /** Any CSS colour. Highlighter yellow when left out. */
  color?: string
  className?: string
  style?: CSSProperties
}

/**
 * Draws one highlighter pass that fills the box it is given. Position it behind text with absolute classes.
 */
export function Swipe({ color = 'var(--sun)', className, style }: SwipeProps) {
  return (
    <span
      aria-hidden="true"
      className={cx('pointer-events-none block', className)}
      style={{ backgroundColor: color, clipPath: SWIPE_SHAPE, ...style }}
    />
  )
}

interface MarkedProps {
  children: ReactNode
  /** Lets a row of choices mark only the chosen one without changing its size. */
  on?: boolean
  color?: string
  /** How far the swipe reaches past the text on each side, in pixels. */
  outset?: number
  turn?: number
  className?: string
}

/**
 * Puts a highlighter swipe behind its children, a little wider than them and slightly turned.
 */
export function Marked({ children, on = true, color, outset = 8, turn = -1.2, className }: MarkedProps) {
  return (
    <span className={cx('relative z-0 inline-block', className)}>
      {on && (
        <Swipe
          color={color}
          className="absolute -z-10 origin-left animate-swipe"
          style={{ left: -outset, right: -outset, top: -1, bottom: -1, rotate: `${turn}deg` }}
        />
      )}
      {children}
    </span>
  )
}

/** One pass of the pen: where it goes and how hard it presses. */
interface Stroke {
  d: string
  width: number
}

interface PenSvgProps {
  strokes: Stroke[]
  viewBox: string
  /** Stretches the drawing to its box instead of keeping its shape. */
  stretch?: boolean
  color?: string
  className?: string
  style?: CSSProperties
  width?: number
  height?: number
}

/**
 * Draws pen strokes on top of each other. Stroke widths stay in screen pixels however the drawing is scaled,
 * the way a real nib keeps its width.
 */
function PenSvg({ strokes, viewBox, stretch, color, className, style, width, height }: PenSvgProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox={viewBox}
      width={width}
      height={height}
      preserveAspectRatio={stretch ? 'none' : 'xMidYMid meet'}
      className={cx('pointer-events-none overflow-visible', className)}
      style={style}
      fill="none"
      stroke={color ?? 'var(--pen)'}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {strokes.map((stroke) => (
        <path key={stroke.d} d={stroke.d} strokeWidth={stroke.width} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  )
}

/** The four quarters of a pen loop in a 100 by 100 box, drawn anticlockwise from the top. */
const LOOP_STROKES: Stroke[] = [
  { d: 'M66 7 C30 -3 -1 22 3 54', width: 2.1 },
  { d: 'M3 54 C7 86 36 102 64 96', width: 2.8 },
  { d: 'M64 96 C92 90 103 62 97 37', width: 2.4 },
  { d: 'M97 37 C92 13 64 0 36 10', width: 1.8 },
]

interface PenLoopProps {
  /** How hard the pen presses; 1 suits a loop around a word. */
  weight?: number
  color?: string
  className?: string
  style?: CSSProperties
}

/**
 * A pen circle that fills its box. It presses hardest on the way down and lifts off at the end,
 * so the ends overlap without meeting.
 */
export function PenLoop({ weight = 1, color, className, style }: PenLoopProps) {
  return (
    <PenSvg
      strokes={LOOP_STROKES.map((stroke) => ({ d: stroke.d, width: stroke.width * weight }))}
      viewBox="0 0 100 100"
      stretch
      color={color}
      className={cx('h-full w-full', className)}
      style={style}
    />
  )
}

interface LoopedProps {
  children: ReactNode
  on?: boolean
  weight?: number
  color?: string
  /** How far the loop reaches past the content, in pixels. */
  outset?: number
  className?: string
}

/**
 * Draws a pen loop around its children when `on`.
 */
export function Looped({ children, on = true, weight = 0.85, color, outset = 0, className }: LoopedProps) {
  return (
    <span className={cx('relative inline-flex items-center justify-center', className)}>
      {children}
      {on && (
        <span className="pointer-events-none absolute animate-fade" style={{ inset: -outset }}>
          <PenLoop weight={weight} color={color} />
        </span>
      )}
    </span>
  )
}

interface PenArrowProps {
  width: number
  height: number
  /** Where the arrow starts, as shares of the box. */
  from: [number, number]
  /** Where the curve leans to. */
  bend: [number, number]
  /** Where it points. */
  to: [number, number]
  weight?: number
  color?: string
  className?: string
}

/**
 * A curved pen arrow: one stroke for the shaft and two lighter flicks for the head.
 */
export function PenArrow({ width, height, from, bend, to, weight = 1, color, className }: PenArrowProps) {
  const point = ([x, y]: [number, number]): [number, number] => [x * width, y * height]
  const [fx, fy] = point(from)
  const [bx, by] = point(bend)
  const [tx, ty] = point(to)
  const angle = Math.atan2(ty - by, tx - bx)
  const head = 8
  const a = [tx + head * Math.cos(angle + 2.653), ty + head * Math.sin(angle + 2.653)]
  const b = [tx + head * 1.05 * Math.cos(angle - 2.618), ty + head * 1.05 * Math.sin(angle - 2.618)]
  const fix = (value: number) => value.toFixed(1)
  return (
    <PenSvg
      strokes={[
        { d: `M${fix(fx)} ${fix(fy)} Q${fix(bx)} ${fix(by)} ${fix(tx)} ${fix(ty)}`, width: 2.4 * weight },
        { d: `M${fix(a[0])} ${fix(a[1])} L${fix(tx)} ${fix(ty)} L${fix(b[0])} ${fix(b[1])}`, width: 1.9 * weight },
      ]}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      color={color}
      className={cx('shrink-0', className)}
    />
  )
}

interface PenUnderlineProps {
  width?: number
  color?: string
  className?: string
}

/**
 * A quick double underline: a firm stroke out and a lighter one back.
 */
export function PenUnderline({ width = 36, color, className }: PenUnderlineProps) {
  const w = width
  return (
    <PenSvg
      strokes={[
        { d: `M1 4 C${0.25 * w} 1.5 ${0.6 * w} 6 ${w - 1} 2.5`, width: 2.5 },
        { d: `M${0.1 * w} 8 C${0.4 * w} 6 ${0.7 * w} 9.5 ${0.93 * w} 6.5`, width: 1.8 },
      ]}
      viewBox={`0 0 ${w} 12`}
      width={w}
      height={12}
      color={color}
      className={className}
    />
  )
}

/** The marks the pen can make with two or three strokes. */
export type PenSignKind = 'tick' | 'cross' | 'wait' | 'tally'

const SIGNS: Record<PenSignKind, { box: string; strokes: Stroke[] }> = {
  tick: {
    box: '0 0 22 18',
    strokes: [
      { d: 'M2 10 L7 16', width: 2.9 },
      { d: 'M7 16 C9 9 14 4 20 1', width: 2.2 },
    ],
  },
  cross: {
    box: '0 0 20 20',
    strokes: [
      { d: 'M3 3 C7 7 12 12 17 17', width: 2.7 },
      { d: 'M17 2 C12 8 7 13 2 18', width: 2.1 },
    ],
  },
  wait: {
    box: '0 0 26 28',
    strokes: [
      { d: 'M17 3 C9 1 2 7 3 15', width: 2.2 },
      { d: 'M3 15 C4 23 13 26 19 21 C23 18 24 12 21 8', width: 2.7 },
    ],
  },
  tally: {
    box: '0 0 30 30',
    strokes: [
      { d: 'M4 3 L6 27', width: 2.8 },
      { d: 'M14 2 L15 27', width: 2.4 },
      { d: 'M23 4 L25 28', width: 2.6 },
    ],
  },
}

interface PenSignProps {
  kind: PenSignKind
  color?: string
  /** The side of the square the mark is drawn in. */
  size?: number
  className?: string
}

/**
 * A small mark made with the pen: a tick, a cross, an open circle for "still working", or three tally strokes.
 */
export function PenSign({ kind, color, size = 22, className }: PenSignProps) {
  const sign = SIGNS[kind]
  return (
    <PenSvg strokes={sign.strokes} viewBox={sign.box} width={size} height={size} color={color} className={cx('shrink-0', className)} />
  )
}

/** The hand-drawn dot that means Add everywhere: not quite a circle. */
const BLOB_PATH = 'M32 2 C48 0 62 13 62 31 C63 49 50 62 32 62 C15 63 1 50 2 32 C2 15 14 3 32 2 Z'

interface BlobProps {
  size: number
  color?: string
  /** The colour of the ring that lifts the dot off what is behind it. */
  ring?: string
  children?: ReactNode
  className?: string
}

/**
 * The yellow dot, turned a little, with whatever is given drawn in its middle.
 */
export function Blob({ size, color = 'var(--sun)', ring, children, className }: BlobProps) {
  return (
    <span
      aria-hidden="true"
      className={cx('relative inline-flex shrink-0 items-center justify-center text-on-sun', className)}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 64 64" className="absolute inset-0 h-full w-full overflow-visible" style={{ rotate: '-8deg' }}>
        <path d={BLOB_PATH} fill={color} stroke={ring} strokeWidth={ring ? 64 * 0.085 : 0} />
      </svg>
      <span className="relative flex items-center justify-center">{children}</span>
    </span>
  )
}

interface AddDotProps {
  size?: number
  ring?: string
  /** Draws a minus in place of the plus, for "Add expense". */
  minus?: boolean
  className?: string
}

/**
 * The yellow Add dot with its plus.
 */
export function AddDot({ size = 60, ring, minus, className }: AddDotProps) {
  const arm = size * 0.19
  const stroke = Math.max(2.4, size * 0.075)
  return (
    <Blob size={size} ring={ring} className={className}>
      <svg width={arm * 2} height={arm * 2} viewBox={`${-arm} ${-arm} ${arm * 2} ${arm * 2}`} className="overflow-visible">
        <path
          d={minus ? `M${-arm} 0 H${arm}` : `M${-arm} 0 H${arm} M0 ${-arm} V${arm}`}
          stroke="var(--on-sun)"
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
        />
      </svg>
    </Blob>
  )
}

interface HandNoteProps {
  children: ReactNode
  small?: boolean
  turn?: number
  color?: string
  className?: string
}

/**
 * A few words written in pen, turned a little. Use it for one remark a screen makes about its numbers,
 * never for anything the user must read to use the app.
 */
export function HandNote({ children, small, turn = -4, color, className }: HandNoteProps) {
  return (
    <span
      className={cx('inline-block', small ? 't-hand-sm' : 't-hand', className)}
      style={{ rotate: `${turn}deg`, color: color ?? 'var(--pen)' }}
    >
      {children}
    </span>
  )
}
