//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { ReactNode } from 'react'
import { RotateCw } from 'lucide-react'
import { cx } from '../lib/cx'
import { Pill, TextButton } from './buttons'
import { Slip } from './groups'
import { PenWord } from './marks'

interface SpinnerProps {
  /** The side of one dot, in pixels. */
  size?: number
  label?: string
  className?: string
}

/**
 * Three hand-drawn dots that take turns lighting up.
 */
export function Spinner({ size = 10, label = 'Loading', className }: SpinnerProps) {
  return (
    <span role="status" aria-label={label} className={cx('beat inline-flex items-center', className)} style={{ gap: size * 0.6 }}>
      {[0, 1, 2].map((dot) => (
        <i key={dot} style={{ width: size, height: size }} />
      ))}
    </span>
  )
}

interface LoadingStateProps {
  text?: string
  className?: string
}

/**
 * What a screen shows while its first data is on the way.
 */
export function LoadingState({ text = 'Loading…', className }: LoadingStateProps) {
  return (
    <div className={cx('flex w-full flex-col items-center gap-3 py-9', className)}>
      <Spinner label={text} />
      <p className="t-label text-ink2" aria-hidden="true">
        {text}
      </p>
    </div>
  )
}

interface EmptyStateProps {
  icon?: ReactNode
  title: string
  message?: ReactNode
  /** Buttons or links that get the user started. */
  children?: ReactNode
  className?: string
}

/**
 * What a list shows when it has nothing in it: a plain sentence and a way to start.
 */
export function EmptyState({ icon, title, message, children, className }: EmptyStateProps) {
  return (
    <div className={cx('flex w-full flex-col items-start gap-2 py-[18px]', className)}>
      {icon && <span className="mb-0.5 text-ink2">{icon}</span>}
      <h2 className="t-headline text-ink">{title}</h2>
      {message && <p className="t-body max-w-prose text-ink2">{message}</p>}
      {children && <div className="mt-2.5 flex flex-wrap gap-2.5">{children}</div>}
    </div>
  )
}

interface ErrorStateProps {
  message: string
  onRetry?: () => void
  className?: string
}

/**
 * What a screen shows when its data did not load, with a way to try again.
 */
export function ErrorState({ message, onRetry, className }: ErrorStateProps) {
  return (
    <Slip className={className}>
      <div role="alert" className="flex flex-col items-start gap-2.5">
        <PenWord tone="red">Did not load</PenWord>
        <p className="t-body text-ink">{message}</p>
        {onRetry && (
          <Pill icon={<RotateCw size={16} strokeWidth={2.5} />} onClick={onRetry}>
            Try again
          </Pill>
        )}
      </div>
    </Slip>
  )
}

interface SectionStateProps {
  /** Set it when the section did not load. Without it the section is still loading. */
  onRetry?: () => void
}

/**
 * What one section of a screen shows while it loads by itself, or when it did not load. It is small, because the rest
 * of the screen is there already.
 */
export function SectionState({ onRetry }: SectionStateProps) {
  if (!onRetry) {
    return (
      <div className="flex min-h-[58px] items-center">
        <Spinner size={8} />
      </div>
    )
  }
  return (
    <p role="alert" className="t-body flex min-h-[58px] flex-wrap items-center gap-x-2.5 text-ink2">
      These did not load.
      <TextButton onClick={onRetry}>Try again</TextButton>
    </p>
  )
}

interface FormErrorProps {
  /** What went wrong. Nothing is drawn when it is empty. */
  children?: ReactNode
  className?: string
}

/**
 * What went wrong with a form, in red where the user is looking. Screen readers hear it at once.
 */
export function FormError({ children, className }: FormErrorProps) {
  if (!children) return null
  return (
    <p role="alert" data-testid="form-error" className={cx('t-body-strong text-out', className)}>
      {children}
    </p>
  )
}

interface FormNoteProps {
  /** What went well. Nothing is drawn when it is empty. */
  children?: ReactNode
  className?: string
}

/**
 * Good news about a form, in green: the email was sent, the change was saved.
 */
export function FormNote({ children, className }: FormNoteProps) {
  if (!children) return null
  return (
    <p role="status" data-testid="form-note" className={cx('t-body-strong text-in', className)}>
      {children}
    </p>
  )
}
