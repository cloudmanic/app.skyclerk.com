//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { ButtonHTMLAttributes, KeyboardEvent, ReactNode, RefAttributes } from 'react'
import { Link, type LinkProps } from 'react-router'
import { cx } from '../lib/cx'
import { Looped, Marked, PenArrow } from './pen'
import { Spinner } from './states'

/** What a button is for, which decides its colours. */
export type PillVariant = 'main' | 'plain' | 'danger'

/** How big a button is: the action at the foot of a screen, a button in the page, or one inside a row. */
export type PillSize = 'big' | 'regular' | 'small'

interface PillLook {
  variant?: PillVariant
  size?: PillSize
  /** Whether the button takes all the width it is offered. Big buttons do unless told otherwise. */
  fills?: boolean
  /** Drawn before the words. The main button on paper tints it highlighter yellow. */
  icon?: ReactNode
  /** Shows the working dots in place of the words and stops a second click. */
  busy?: boolean
}

const SIZES: Record<PillSize, string> = {
  big: 'min-h-[60px] px-[26px] gap-2.5',
  regular: 'min-h-[50px] px-5 gap-2',
  small: 'min-h-[38px] px-4 gap-2',
}

/**
 * The classes of a pill, for a button or for a link that looks like one.
 */
export function pillClass({ variant = 'plain', size = 'regular', fills }: PillLook, className?: string): string {
  const type =
    size === 'small' ? 't-button-sm' : variant === 'main' ? (size === 'big' ? 't-button-big' : 't-button-main') : size === 'big' ? 't-button text-[17px]' : 't-button'
  const face =
    variant === 'main'
      ? 'bg-btn text-on-btn border-transparent'
      : variant === 'danger'
        ? 'bg-(--btn-plain) text-out border-out'
        : 'bg-(--btn-plain) text-ink border-ink'
  return cx(
    'inline-flex shrink-0 items-center justify-center rounded-full border-[1.5px] whitespace-nowrap select-none',
    'transition-[transform,opacity] duration-100 active:scale-[0.97] active:opacity-85 hover:opacity-90',
    'disabled:opacity-45 disabled:active:scale-100 aria-disabled:opacity-45',
    SIZES[size],
    type,
    face,
    (fills ?? size === 'big') && 'w-full',
    className,
  )
}

/**
 * What goes inside a pill: the icon, the words, or the working dots.
 */
function PillBody({ variant = 'plain', icon, busy, children }: PillLook & { children: ReactNode }) {
  if (busy) return <Spinner size={8} label="Working" />
  return (
    <>
      {icon && <span className={cx('flex shrink-0', variant === 'main' && 'text-(--btn-icon)')}>{icon}</span>}
      <span className="truncate">{children}</span>
    </>
  )
}

type PillProps = PillLook & ButtonHTMLAttributes<HTMLButtonElement> & RefAttributes<HTMLButtonElement>

/**
 * The look's button: a pill. The main one is filled and speaks in the headline face; the others are outlines.
 * Use one main button per screen.
 */
export function Pill({ variant, size, fills, icon, busy, className, children, type = 'button', disabled, ...rest }: PillProps) {
  return (
    <button type={type} className={pillClass({ variant, size, fills }, className)} disabled={disabled || busy} aria-busy={busy} {...rest}>
      <PillBody variant={variant} icon={icon} busy={busy}>
        {children}
      </PillBody>
    </button>
  )
}

type PillLinkProps = PillLook & LinkProps

/**
 * A link to another screen that looks like a pill.
 */
export function PillLink({ variant, size, fills, icon, className, children, ...rest }: PillLinkProps) {
  return (
    <Link className={pillClass({ variant, size, fills }, className)} {...rest}>
      <PillBody variant={variant} icon={icon}>
        {children as ReactNode}
      </PillBody>
    </Link>
  )
}

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>, RefAttributes<HTMLButtonElement> {
  /** What a screen reader says, since the button has no words. */
  label: string
  icon: ReactNode
  variant?: PillVariant
  size?: PillSize
}

/**
 * A round button with only an icon.
 */
export function IconButton({ label, icon, variant = 'plain', size = 'regular', className, type = 'button', ...rest }: IconButtonProps) {
  const side = size === 'big' ? 'size-[60px]' : size === 'regular' ? 'size-[50px]' : 'size-[38px]'
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cx(pillClass({ variant, size, fills: false }), '!px-0', side, className)}
      {...rest}
    >
      {icon}
    </button>
  )
}

const LINK_CLASS = 'inline-flex min-h-11 items-center gap-1.5 text-[14px] font-semibold text-pen hover:opacity-70 active:opacity-60 disabled:opacity-45'

/**
 * The hand-drawn arrow that follows a link, as in "All reports →".
 */
function LinkArrow() {
  return <PenArrow width={28} height={16} from={[0.07, 0.56]} bend={[0.43, 0.31]} to={[0.86, 0.5]} weight={0.85} />
}

interface TextButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, RefAttributes<HTMLButtonElement> {
  /** Draws the pen arrow after the words. */
  arrow?: boolean
}

/**
 * A text link in pen colour that runs an action.
 */
export function TextButton({ arrow, className, children, type = 'button', ...rest }: TextButtonProps) {
  return (
    <button type={type} className={cx(LINK_CLASS, className)} {...rest}>
      {children}
      {arrow && <LinkArrow />}
    </button>
  )
}

/**
 * A text link in pen colour that goes to another screen.
 */
export function TextLink({ arrow, className, children, ...rest }: LinkProps & { arrow?: boolean }) {
  return (
    <Link className={cx(LINK_CLASS, className)} {...rest}>
      {children as ReactNode}
      {arrow && <LinkArrow />}
    </Link>
  )
}

/** One choice in a row of words. */
export interface Segment<Value> {
  value: Value
  label: string
}

interface WordTabsProps<Value> {
  value: Value
  onChange: (value: Value) => void
  segments: Array<Segment<Value>>
  /** `marker` swipes the chosen word with the highlighter; the loops circle it in pen. */
  look?: 'marker' | 'loop' | 'big-loop'
  /** What the row chooses, for screen readers. */
  label: string
  className?: string
}

/**
 * A row of words where one is chosen, such as All, Income, Expenses. Tab stops at it once, and the arrow keys go from
 * word to word. Only Enter and Space choose, because a choice can drop other choices, and a word on the way must not.
 */
export function WordTabs<Value extends string | number>({ value, onChange, segments, look = 'marker', label, className }: WordTabsProps<Value>) {
  const chosen = segments.findIndex((segment) => segment.value === value)

  /** Goes to the next word or the one before, and around at the ends. */
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const tabs = [...event.currentTarget.children] as HTMLElement[]
    const at = tabs.indexOf(event.target as HTMLElement)
    const last = tabs.length - 1
    const next = { ArrowRight: at === last ? 0 : at + 1, ArrowLeft: at === 0 ? last : at - 1, Home: 0, End: last }[event.key]
    if (at < 0 || next === undefined) return
    event.preventDefault()
    tabs[next].focus()
  }

  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className={cx('flex flex-wrap items-center', look === 'marker' ? '-ml-2 gap-1.5' : '-ml-[13px] gap-0.5', className)}>
      {segments.map((segment, index) => {
        const isOn = segment.value === value
        return (
          <button
            key={String(segment.value)}
            type="button"
            role="tab"
            aria-selected={isOn}
            tabIndex={index === Math.max(chosen, 0) ? 0 : -1}
            onClick={() => !isOn && onChange(segment.value)}
            className="flex min-h-11 items-center whitespace-nowrap hover:opacity-80 active:opacity-55"
          >
            {look === 'marker' ? (
              <span className="px-2">
                <Marked on={isOn} outset={6} className={cx('t-choice', isOn ? 'text-on-sun' : 'text-ink2')}>
                  {segment.label}
                </Marked>
              </span>
            ) : look === 'loop' ? (
              <Looped on={isOn} className="t-body-strong h-[30px] px-[13px] text-ink">
                {segment.label}
              </Looped>
            ) : (
              <Looped on={isOn} weight={1} className={cx('t-choice h-10 px-[13px] text-[22px] text-ink', isOn ? 'font-extrabold' : 'font-semibold')}>
                {segment.label}
              </Looped>
            )}
          </button>
        )
      })}
    </div>
  )
}

interface LoadMoreProps {
  busy?: boolean
  onClick: () => void
}

/**
 * The key at the foot of a paged list.
 */
export function LoadMore({ busy, onClick }: LoadMoreProps) {
  return (
    <Pill fills busy={busy} onClick={onClick} data-testid="load-more">
      Load more
    </Pill>
  )
}
