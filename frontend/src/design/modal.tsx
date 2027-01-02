//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cx } from '../lib/cx'
import { useLayer } from './layers'

/**
 * The open modals, oldest first. The last one holds the keyboard, even while a menu is open above it, and the
 * page behind cannot scroll until all are closed.
 */
const stack: symbol[] = []

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Returns the name that ties a radio button to its group, or null for any other control.
 */
function groupOf(item: Element | null): string | null {
  return item instanceof HTMLInputElement && item.type === 'radio' && item.name ? item.name : null
}

/**
 * Leaves one radio button of each group, as Tab stops at a group once: the one that has the keyboard, or else the
 * chosen one, or else the first.
 */
function oneStopPerGroup(items: HTMLElement[]): HTMLElement[] {
  return items.filter((item) => {
    const name = groupOf(item)
    if (!name) return true
    const group = items.filter((other) => groupOf(other) === name) as HTMLInputElement[]
    return item === (group.find((radio) => radio === document.activeElement) ?? group.find((radio) => radio.checked) ?? group[0])
  })
}

interface ModalProps {
  /** What the modal is, for screen readers. */
  label: string
  /** Runs when the user backs out with Escape or a click on the veil. Leave it out for a modal that must be answered. */
  onClose?: () => void
  /** Where the box sits: in the middle, or at the foot of a phone's screen and in the middle of anything wider. */
  placement?: 'center' | 'sheet'
  children: ReactNode
  className?: string
}

/**
 * A box above the page with a veil behind it. It keeps the keyboard inside itself, closes on Escape,
 * stops the page behind from scrolling, and gives the keyboard back to where it was when it closes.
 */
export function Modal({ label, onClose, placement = 'center', children, className }: ModalProps) {
  const box = useRef<HTMLDivElement>(null)
  // A field with `autoFocus` has the keyboard before the effect runs, so what had it is looked up while drawing.
  const [opener] = useState(() => document.activeElement)
  useLayer(true, () => onClose?.())

  useEffect(() => {
    const id = Symbol('modal')
    stack.push(id)
    const element = box.current
    const before = (element?.contains(document.activeElement) ? opener : document.activeElement) as HTMLElement | null
    // The first field gets the keyboard, so a dialog with a question can be answered without the mouse. In a group of
    // radio buttons that is the chosen one.
    const fields = [...(element?.querySelectorAll<HTMLElement>('[autofocus], input:not([type="hidden"]):not([disabled]), textarea:not([disabled])') ?? [])]
    const first = oneStopPerGroup(fields)[0] ?? element?.querySelector<HTMLElement>(FOCUSABLE)
    ;(first ?? element)?.focus({ preventScroll: true })
    // A field that is not shown cannot take the keyboard. The box takes it then, so it still leaves the page behind.
    if (element && !element.contains(document.activeElement)) element.focus({ preventScroll: true })
    document.documentElement.style.overflow = 'hidden'

    /** Keeps Tab inside the top modal. */
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Tab' || stack[stack.length - 1] !== id || !element) return
      // The items of an open menu take the keyboard but are not stops of Tab, so they do not count as the last control.
      const items = oneStopPerGroup([...element.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((item) => item.tabIndex >= 0 && (item.offsetParent !== null || item === document.activeElement)))
      if (items.length === 0) {
        event.preventDefault()
        return
      }
      const firstItem = items[0]
      const lastItem = items[items.length - 1]
      const active = document.activeElement
      if (event.shiftKey && (active === firstItem || !element.contains(active))) {
        event.preventDefault()
        lastItem.focus()
      } else if (!event.shiftKey && (active === lastItem || !element.contains(active))) {
        event.preventDefault()
        firstItem.focus()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      stack.splice(stack.indexOf(id), 1)
      if (stack.length === 0) document.documentElement.style.overflow = ''
      before?.focus?.({ preventScroll: true })
    }
  }, [opener])

  return createPortal(
    <div className={cx('fixed inset-0 z-50 flex justify-center', placement === 'sheet' ? 'items-end md:items-center' : 'items-center')}>
      <div className="absolute inset-0 animate-fade bg-scrim" onClick={() => onClose?.()} aria-hidden="true" />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={cx('surface-paper relative animate-rise outline-none', className)}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}
