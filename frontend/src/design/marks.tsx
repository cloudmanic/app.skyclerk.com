//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useContext, useState, type ReactNode } from 'react'
import { cx } from '../lib/cx'
import { formatMoney, MoneyFormatContext, splitMoney, type MoneySign } from '../lib/money'
import { Swipe } from './pen'

/** The ink of a word written in pen. `quiet` is for a state that asks nothing of anybody, such as a draft. */
export type PenTone = 'red' | 'green' | 'blue' | 'quiet'

const TONES: Record<PenTone, string> = { red: 'text-out', green: 'text-in', blue: 'text-pen', quiet: 'text-ink2' }

interface PenWordProps {
  children: ReactNode
  tone: PenTone
  /** Makes the word land when it appears, for a status that just changed. */
  lands?: boolean
  className?: string
}

/**
 * A status written in pen and turned a little: "Pending", "Processed", "Rejected".
 */
export function PenWord({ children, tone, lands, className }: PenWordProps) {
  return (
    <span className={cx('t-hand-sm inline-block whitespace-nowrap px-1', TONES[tone], lands ? 'animate-land' : '-rotate-3', className)}>{children}</span>
  )
}

interface ChipProps {
  children: ReactNode
  className?: string
}

/**
 * A label on an entry: a word on a short pass of pale blue marker.
 */
export function LabelChip({ children, className }: ChipProps) {
  return <span className={cx('slant t-chip text-on-tag', className)}>{children}</span>
}

/**
 * One short status beside a heading, marked with the highlighter, such as "3 new".
 */
export function Tag({ children, className }: ChipProps) {
  return (
    <span className={cx('slant t-chip text-on-sun', className)} style={{ ['--slant' as string]: 'var(--sun)' }}>
      {children}
    </span>
  )
}

/** Background and text pairs for avatars without a picture. Each pair passes 4.5:1. */
const AVATAR_COLORS: Array<[face: string, text: string]> = [
  ['#8e24aa', '#ffffff'],
  ['#26c6da', '#272f32'],
  ['#f57c00', '#272f32'],
  ['#00897b', '#ffffff'],
  ['#c62828', '#ffffff'],
  ['#3949ab', '#ffffff'],
  ['#1a237e', '#ffffff'],
  ['#7cb342', '#272f32'],
]

/**
 * Returns up to two initials: the first letters of the first two words of a name.
 */
export function initialsOf(name: string): string {
  return name
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0].toUpperCase())
    .join('')
}

/**
 * Picks the same colour for the same name every time, so a contact keeps its colour between visits.
 */
export function avatarColorIndex(name: string): number {
  let sum = 0
  for (const letter of name.toLowerCase()) sum = (sum * 31 + (letter.codePointAt(0) ?? 0)) % 1_000_003
  return sum % AVATAR_COLORS.length
}

const AVATAR_SIZES = {
  small: { side: 28, radius: 8, font: 10.5, ring: 2 },
  row: { side: 34, radius: 9, font: 12.5, ring: 2 },
  large: { side: 72, radius: 19, font: 27, ring: 4 },
}

interface AvatarProps {
  name: string
  /** The picture the server made for the contact, when there is one. */
  url?: string | null
  size?: keyof typeof AVATAR_SIZES
  className?: string
}

/**
 * A contact's picture as a sticker: a rounded square with a white edge. It shows the initials on a colour picked
 * from the name while the picture loads, when there is none, and when it fails.
 */
export function Avatar({ name, url, size = 'row', className }: AvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const { side, radius, font, ring } = AVATAR_SIZES[size]
  const [face, text] = AVATAR_COLORS[avatarColorIndex(name)]
  const showsPicture = Boolean(url) && failedUrl !== url
  return (
    <span
      aria-hidden="true"
      className={cx('relative inline-flex shrink-0 items-center justify-center overflow-hidden font-bold', size === 'large' && '-rotate-5', className)}
      style={{
        width: side,
        height: side,
        margin: ring,
        borderRadius: radius,
        fontSize: font,
        letterSpacing: '0.03em',
        backgroundColor: face,
        color: text,
        boxShadow: `0 0 0 ${ring}px var(--avatar-ring), 0 0 0 ${ring + 1}px var(--avatar-edge)`,
      }}
    >
      {initialsOf(name)}
      {showsPicture && (
        <img src={url ?? undefined} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" onError={() => setFailedUrl(url ?? null)} />
      )}
    </span>
  )
}

/** Which way money went. It decides the colour of an amount on every surface: green in, red out. */
export type MoneyFlow = 'in' | 'out'

/**
 * Returns the way an amount's sign stands for, or nothing for zero.
 */
export function flowOf(amount: number): MoneyFlow | undefined {
  return amount > 0 ? 'in' : amount < 0 ? 'out' : undefined
}

/**
 * Returns the text colour class for money that went one way, or none to take the surrounding colour.
 */
export function flowClass(flow: MoneyFlow | undefined): string | undefined {
  return flow === 'in' ? 'text-in' : flow === 'out' ? 'text-out' : undefined
}

interface MoneyTextProps {
  amount: number
  sign?: MoneySign
  /** `ledger` colours by the amount's sign, a flow forces a colour, `inherit` takes the colour of the text around it. */
  tone?: 'ledger' | 'inherit' | MoneyFlow
  cents?: boolean
  className?: string
}

/**
 * An amount of money in the account's currency, with a plus on income and a true minus sign on expenses.
 * Money in a list is always drawn with this.
 */
export function MoneyText({ amount, sign = 'both', tone = 'ledger', cents = true, className }: MoneyTextProps) {
  const format = useContext(MoneyFormatContext)
  const flow = tone === 'ledger' ? flowOf(amount) : tone === 'inherit' ? undefined : tone
  return <span className={cx('t-money whitespace-nowrap', flowClass(flow), className)}>{formatMoney(amount, { format, sign, cents })}</span>
}

interface FigureProps {
  /** Money that is already written out, such as "$2,176.12". */
  text: string
  /** The size of the digits in pixels, or any CSS length such as a clamp(). */
  size?: number | string
  /** Whether the figure stands on the highlighter. Without it the figure takes the colour of the surface. */
  marked?: boolean
  flow?: MoneyFlow
  className?: string
}

/**
 * The one figure a screen is about: heavy serif digits on a highlighter swipe, with the cents raised.
 */
export function Figure({ text, size = 82, marked = true, flow, className }: FigureProps) {
  const parts = splitMoney(text)
  const fontSize = typeof size === 'number' ? `${size}px` : size
  const color = marked ? (flow === 'in' ? '#2f5f12' : flow === 'out' ? '#a80f0f' : 'var(--on-sun)') : undefined
  return (
    <span
      role="img"
      aria-label={text}
      className={cx('t-figure relative z-0 inline-flex items-start whitespace-nowrap', !marked && flowClass(flow), className)}
      style={{ fontSize, color, marginRight: marked ? '0.16em' : undefined }}
    >
      {marked && <Swipe className="absolute -z-10 -rotate-[1.2deg]" style={{ left: '-0.16em', right: '-0.16em', top: '0.02em', bottom: '0.02em' }} />}
      <FigureCells text={parts.whole} />
      {parts.cents && (
        <span style={{ fontSize: '0.39em', marginTop: '0.42em', marginLeft: '0.03em' }}>
          <FigureCells text={parts.cents} />
        </span>
      )}
      {parts.symbol && <FigureCells text={parts.symbol} />}
    </span>
  )
}

/**
 * Draws characters side by side with every digit in a cell of the same width, because the face has no even-width digits
 * and a figure that changes would otherwise jump. The face is wider at small sizes, where `cell` can give more room.
 */
export function FigureCells({ text, cell = 'w-[0.62em]' }: { text: string; cell?: string }) {
  return (
    <span aria-hidden="true" className="inline-flex">
      {[...text].map((character, index) => (
        <span key={index} className={/\d/.test(character) ? `inline-block text-center ${cell}` : undefined}>
          {character === ' ' ? '\u00a0' : character}
        </span>
      ))}
    </span>
  )
}
