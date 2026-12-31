//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cx } from '../lib/cx'

/** The open modals, oldest first. Only the last one answers the Escape key and holds the keyboard. */
const stack: symbol[] = []

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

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
  const close = useRef(onClose)
  // The Escape handler is set up once, so it reads the newest `onClose` from here.
  useEffect(() => {
    close.current = onClose
  })

  useEffect(() => {
    const id = Symbol('modal')
    stack.push(id)
    const before = document.activeElement as HTMLElement | null
    const element = box.current
    // The first field gets the keyboard, so a dialog with a question can be answered without the mouse.
    const first =
      element?.querySelector<HTMLElement>('[autofocus], input:not([type="hidden"]):not([disabled]), textarea:not([disabled])') ?? element?.querySelector<HTMLElement>(FOCUSABLE)
    ;(first ?? element)?.focus({ preventScroll: true })
    // A field that is not shown cannot take the keyboard. The box takes it then, so it still leaves the page behind.
    if (element && !element.contains(document.activeElement)) element.focus({ preventScroll: true })
    document.documentElement.style.overflow = 'hidden'

    /** Handles Escape and keeps Tab inside the top modal. */
    function onKey(event: KeyboardEvent) {
      if (stack[stack.length - 1] !== id || !element) return
      if (event.key === 'Escape' && close.current) {
        event.stopPropagation()
        close.current()
        return
      }
      if (event.key !== 'Tab') return
      const items = [...element.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((item) => item.offsetParent !== null || item === document.activeElement)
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
  }, [])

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
