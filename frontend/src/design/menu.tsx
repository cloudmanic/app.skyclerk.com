//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type HTMLAttributes, type KeyboardEvent, type ReactElement, type ReactNode, type RefObject } from 'react'
import { Ellipsis } from 'lucide-react'
import { flushSync } from 'react-dom'
import { cx } from '../lib/cx'
import { foldText } from '../lib/text'
import { IconButton } from './buttons'
import { useLayer } from './layers'

/** How far a popover stays from the edges of the window, and from the control it belongs to, in pixels. */
const EDGE = 8
const GAP = 4

/** How long after it opens a popover follows its text box instead of closing when the page moves. */
const KEYBOARD_RISES_MS = 600

/** How long after a finger is lifted its click can still come. */
const CLICK_COMES_MS = 500

/** Where a popover goes: fixed to the window, with the room it may take. */
export interface Place {
  left: number
  /** Set when it hangs under its control. */
  top?: number
  /** Set when it stands on top of its control, so that it stays attached there when its height changes. */
  bottom?: number
  width?: number
  maxHeight: number
}

/**
 * Works out where a popover goes: under its control, or above it when there is no room below and more above.
 * `end` lines up the right edges, as a menu does; `fill` takes the width of the control, as a list does. `seen` is
 * the part of the window that the keyboard of a phone leaves free.
 */
export function placeBy(
  control: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width'>,
  box: { width: number; height: number },
  view: { width: number; height: number; seen?: { top: number; bottom: number } },
  align: 'end' | 'fill',
): Place {
  const below = (view.seen?.bottom ?? view.height) - EDGE - control.bottom - GAP
  const above = control.top - GAP - EDGE - (view.seen?.top ?? 0)
  const opensUp = box.height > below && above > below
  const across =
    align === 'fill' ? { left: control.left, width: control.width } : { left: Math.max(EDGE, Math.min(control.right, view.width - EDGE) - box.width) }
  return opensUp
    ? { ...across, bottom: view.height - control.top + GAP, maxHeight: Math.max(above, 0) }
    : { ...across, top: control.bottom + GAP, maxHeight: Math.max(below, 0) }
}

/**
 * Scrolls a list just enough to show one of its rows. The browser's own way could scroll the page too,
 * and that closes the list.
 */
export function keepInView(list: HTMLElement | null, row: HTMLElement | null | undefined) {
  if (!list || !row) return
  const end = row.offsetTop + row.offsetHeight
  if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop
  else if (end > list.scrollTop + list.clientHeight) list.scrollTop = end - list.clientHeight
}

/**
 * Finds the next text that starts with the typed letter, after the current one and around the end. Returns -1
 * when none does.
 */
export function nextByLetter(texts: string[], from: number, letter: string): number {
  const wanted = foldText(letter)
  for (let step = 1; step <= texts.length; step++) {
    const at = (from + step + texts.length) % texts.length
    if (foldText(texts[at]).startsWith(wanted)) return at
  }
  return -1
}

/**
 * Says whether a key press types a letter or a digit, and is not a shortcut such as Ctrl+C.
 */
export function isLetterKey(event: KeyboardEvent): boolean {
  return event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey
}

/**
 * The classes of one row in a popover. The line under it is inset, and as wide as the box under the current row.
 */
export function popoverRowClass(isCurrent: boolean | 'focus'): string {
  return cx(
    't-body-strong relative flex min-h-11 w-full items-center gap-[11px] px-3.5 text-left first:rounded-t-[13px] last:rounded-b-[13px] active:bg-rule',
    'after:absolute after:bottom-0 after:h-px after:bg-rule last:after:hidden',
    isCurrent === 'focus' ? 'after:inset-x-3.5 focus:bg-rule/60 focus:after:inset-x-0' : isCurrent ? 'bg-rule/60 after:inset-x-0' : 'after:inset-x-3.5',
  )
}

interface PopoverProps extends HTMLAttributes<HTMLDivElement> {
  box: RefObject<HTMLDivElement | null>
  /** The control it belongs to. A press on it is the control's own business and does not count as outside. */
  anchor: RefObject<HTMLElement | null>
  align: 'end' | 'fill'
  /** Runs on Escape, Tab, a press outside, a page scroll and a window resize. */
  onClose: () => void
  /** How many rows show before the box scrolls. */
  rows?: number
  /** Set by a text box: a phone moves the page while its keyboard rises, and that must not close the list. */
  takesTyping?: boolean
}

/**
 * The box that a menu and the list of a field open. Draw it only while it is open, beside its control: it then
 * belongs to the sheet it is in, while the browser draws it above everything and does not cut it off.
 */
export function Popover({ box, anchor, align, onClose, rows, takesTyping, className, children, ...rest }: PopoverProps) {
  const close = useEffectEvent(onClose)
  useLayer(true, onClose)

  // Placed after every draw, because a list grows and shrinks while a person searches in it.
  useLayoutEffect(() => {
    const element = box.current
    if (!element || !anchor.current) return
    if (canPop() && !element.matches(':popover-open')) element.showPopover()
    settle(element, anchor.current, align, rows)
  })

  useEffect(() => {
    const openedAt = Date.now()

    /** Says whether something happened outside the box and its control. */
    function isOutside(event: Event): boolean {
      const target = event.target as Node
      return !box.current?.contains(target) && !anchor.current?.contains(target)
    }

    /**
     * Closes on the first sign of a press outside, as a press on a disabled button never becomes a click. A click
     * without a press before it comes from a screen reader.
     */
    function onPress(event: Event) {
      if (!isOutside(event)) return
      event.preventDefault()
      event.stopPropagation()
      if (event.type === 'pointerdown') swallowPress()
      close()
    }

    /**
     * Leaves the keyboard where it is when the control is pressed, so that the press closes the box by its click. Safari
     * would take the keyboard away from a pressed button, which closes the box early, and the click would open it again.
     */
    function onControlPress(event: Event) {
      const target = event.target as Node
      if (anchor.current?.contains(target) && !(target instanceof HTMLInputElement)) event.preventDefault()
    }

    /** Closes before a sheet decides where Tab goes, so that the sheet sees the keyboard back on the control. */
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key === 'Tab') close()
    }

    /** Closes when the control moves away under the box. */
    function onMove(event: Event) {
      if (event.target instanceof Node && !isOutside(event)) return
      if (takesTyping && Date.now() - openedAt < KEYBOARD_RISES_MS && box.current && anchor.current) settle(box.current, anchor.current, align, rows)
      else close()
    }

    /** Moves the box when the keyboard of a phone comes up, which changes the part of the window that can be seen. */
    function onSight() {
      if (box.current && anchor.current) settle(box.current, anchor.current, align, rows)
    }

    const sight = window.visualViewport
    window.addEventListener('pointerdown', onPress, true)
    window.addEventListener('click', onPress, true)
    window.addEventListener('mousedown', onControlPress, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', onMove, true)
    window.addEventListener('resize', onMove)
    sight?.addEventListener('resize', onSight)
    sight?.addEventListener('scroll', onSight)
    return () => {
      window.removeEventListener('pointerdown', onPress, true)
      window.removeEventListener('click', onPress, true)
      window.removeEventListener('mousedown', onControlPress, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', onMove, true)
      window.removeEventListener('resize', onMove)
      sight?.removeEventListener('resize', onSight)
      sight?.removeEventListener('scroll', onSight)
    }
  }, [box, anchor, align, rows, takesTyping])

  return (
    <div
      ref={box}
      // The browser hides an element with this attribute until it is shown, so it is left out where nothing can show it.
      popover={canPop() ? 'manual' : undefined}
      // A box that scrolls would otherwise be a stop of Tab.
      tabIndex={-1}
      className={cx(
        'surface-paper fixed inset-auto z-50 m-0 animate-fade overflow-y-auto overscroll-contain rounded-[14px] border border-rule2/35 !bg-sheet text-left whitespace-normal outline-none',
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  )
}

/**
 * Keeps the rest of a press from the page, after its start has closed a popover. It ends with the click, or without one
 * a moment after the press, so that the next press counts.
 */
function swallowPress() {
  const rest = ['mousedown', 'pointerup', 'mouseup', 'click', 'auxclick']
  const ends = ['pointerdown', 'pointercancel', 'contextmenu']
  let wait: number | undefined

  /** Lets everything through again. */
  function stop() {
    window.clearTimeout(wait)
    for (const name of rest) window.removeEventListener(name, swallow, true)
    for (const name of ends) window.removeEventListener(name, stop, true)
  }

  /** Stops one event of the press. */
  function swallow(event: Event) {
    event.preventDefault()
    event.stopPropagation()
    if (event.type === 'click' || event.type === 'auxclick') stop()
    else if (event.type === 'pointerup') wait = window.setTimeout(stop, CLICK_COMES_MS)
  }

  for (const name of rest) window.addEventListener(name, swallow, true)
  for (const name of ends) window.addEventListener(name, stop, true)
}

/**
 * Returns the part of the window that can be seen, when a keyboard covers some of it. A page that is zoomed in shows
 * only a small part too, and there the whole window counts.
 */
function seenPart(): { top: number; bottom: number } | undefined {
  const sight = window.visualViewport
  return sight && sight.scale === 1 ? { top: sight.offsetTop, bottom: sight.offsetTop + sight.height } : undefined
}

/**
 * Says whether the browser can draw an element above the page by itself.
 */
function canPop(): boolean {
  return typeof HTMLElement.prototype.showPopover === 'function'
}

/**
 * Measures an open popover and puts it in its place. What was scrolled in it stays where it was.
 */
function settle(element: HTMLElement, control: HTMLElement, align: 'end' | 'fill', rows?: number) {
  const scrolled = element.scrollTop
  element.style.maxHeight = ''
  const first = rows === undefined ? undefined : element.querySelectorAll<HTMLElement>('[role="option"]')[rows]
  const edges = element.offsetHeight - element.clientHeight
  const height = first ? first.offsetTop + edges : element.offsetHeight
  const view = { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight, seen: seenPart() }
  const place = placeBy(control.getBoundingClientRect(), { width: element.offsetWidth, height }, view, align)
  element.style.left = `${place.left}px`
  element.style.top = place.top === undefined ? 'auto' : `${place.top}px`
  element.style.bottom = place.bottom === undefined ? 'auto' : `${place.bottom}px`
  element.style.width = place.width === undefined ? '' : `${place.width}px`
  element.style.maxHeight = `${Math.min(place.maxHeight, height)}px`
  element.scrollTop = scrolled
}

/** One action of a menu. */
export interface MenuItem {
  id: string
  label: string
  /** A lucide icon, size 17, strokeWidth 2.4. */
  icon?: ReactNode
  danger?: boolean
  disabled?: boolean
  onSelect: () => void
}

/** What the button of a menu needs. Spread it on a `Pill` or an `IconButton`. */
export interface MenuTriggerProps {
  ref: RefObject<HTMLButtonElement | null>
  onClick: () => void
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void
  'aria-haspopup': 'menu'
  'aria-expanded': boolean
  'aria-controls': string | undefined
}

export interface MenuProps {
  /** Names the button and the menu: "More for Website refresh", not only "More". */
  label: string
  items: MenuItem[]
  /** The size of the round button. */
  size?: 'regular' | 'small'
  /** Draws another button in place of the round one with three dots. */
  trigger?: (props: MenuTriggerProps) => ReactElement
}

/**
 * The three dots on a row or in a page head, with the actions that are not worth a button of their own.
 * Danger items are drawn last. A menu without items draws nothing.
 */
export function Menu({ label, items, size = 'small', trigger }: MenuProps) {
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [opensAt, setOpensAt] = useState<'first' | 'last' | null>(null)
  const isOpen = opensAt !== null
  const ordered = [...items.filter((item) => !item.danger), ...items.filter((item) => item.danger)]

  // The keyboard goes in as soon as the menu is in its place. The page must not scroll for it, as that would close the menu.
  useLayoutEffect(() => {
    const rows = itemsIn(box.current)
    if (opensAt) rows[opensAt === 'first' ? 0 : rows.length - 1]?.focus({ preventScroll: true })
  }, [opensAt])

  if (items.length === 0) return null

  /** Closes the menu. The button takes the keyboard first, because the item that has it is about to go. */
  function close() {
    button.current?.focus({ preventScroll: true })
    setOpensAt(null)
  }

  /** Runs an action once the menu is gone, so that a dialog it opens gives the keyboard back to the button. */
  function choose(item: MenuItem) {
    if (item.disabled) return
    flushSync(close)
    item.onSelect()
  }

  /** Moves between the items. They are real buttons, so Enter and Space need nothing here. */
  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    const rows = itemsIn(box.current)
    const at = rows.indexOf(document.activeElement as HTMLElement)
    let next: number
    if (event.key === 'ArrowDown') next = (at + 1) % rows.length
    else if (event.key === 'ArrowUp') next = (Math.max(at, 0) - 1 + rows.length) % rows.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = rows.length - 1
    else if (isLetterKey(event)) {
      next = nextByLetter(
        ordered.map((item) => item.label),
        at,
        event.key,
      )
    } else {
      // The Enter that opened the menu, still held down, must not choose its first item.
      if (event.key === 'Enter' && event.repeat) event.preventDefault()
      return
    }
    event.preventDefault()
    event.stopPropagation()
    rows[next]?.focus({ preventScroll: true })
    keepInView(box.current, rows[next])
  }

  const triggerProps: MenuTriggerProps = {
    ref: button,
    onClick: () => (isOpen ? close() : setOpensAt('first')),
    onKeyDown: (event) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      event.preventDefault()
      setOpensAt(event.key === 'ArrowDown' ? 'first' : 'last')
    },
    'aria-haspopup': 'menu',
    'aria-expanded': isOpen,
    'aria-controls': isOpen ? id : undefined,
  }

  return (
    <>
      {/* The ref is handed on to the button here, not read. */}
      {/* oxlint-disable-next-line react/refs */}
      {trigger ? trigger(triggerProps) : <IconButton label={label} size={size} icon={<Ellipsis size={18} strokeWidth={3} />} {...triggerProps} />}
      {isOpen && (
        <Popover
          box={box}
          anchor={button}
          align="end"
          onClose={close}
          id={id}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          // The keyboard can leave by other ways than Tab, as when a screen moves it. Only one menu is ever open because of
          // this.
          onBlur={(event) => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpensAt(null)
          }}
          className="max-w-[calc(100vw-16px)] min-w-[210px]"
        >
          {ordered.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-disabled={item.disabled || undefined}
              onClick={() => choose(item)}
              // The pointer and the keyboard share one current item, so there are never two.
              onPointerMove={(event) => {
                if (document.activeElement !== event.currentTarget) event.currentTarget.focus({ preventScroll: true })
              }}
              className={cx(popoverRowClass('focus'), 'focus-visible:-outline-offset-3', item.danger ? 'text-out' : 'text-ink', item.disabled && 'cursor-default opacity-45')}
            >
              {item.icon && (
                <span aria-hidden="true" className="flex shrink-0">
                  {item.icon}
                </span>
              )}
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </Popover>
      )}
    </>
  )
}

/**
 * Returns the items of an open menu in the order they are drawn.
 */
function itemsIn(box: HTMLElement | null): HTMLElement[] {
  return box ? [...box.querySelectorAll<HTMLElement>('[role="menuitem"]')] : []
}
