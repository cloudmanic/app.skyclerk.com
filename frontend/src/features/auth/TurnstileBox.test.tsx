//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { TurnstileBox } from './TurnstileBox'
import type { TurnstileCheck } from './useTurnstile'

/** Builds a check in one state. */
function checkIn(values: Partial<TurnstileCheck> = {}): TurnstileCheck {
  return { status: 'ready', token: null, problem: null, mount: vi.fn(), reset: vi.fn(), retry: vi.fn(), ...values }
}

describe('TurnstileBox', () => {
  it('hands the hook the element the check is drawn in', () => {
    const check = checkIn()
    render(<TurnstileBox check={check} />)
    expect(check.mount).toHaveBeenCalledWith(expect.any(HTMLDivElement))
    expect(screen.getByTestId('security-check')).toHaveAttribute('data-status', 'ready')
  })

  it('shows it is loading until the check arrives', () => {
    const { rerender } = render(<TurnstileBox check={checkIn({ status: 'loading' })} />)
    expect(screen.getByRole('status', { name: 'Loading the security check' })).toBeInTheDocument()
    rerender(<TurnstileBox check={checkIn({ status: 'ready' })} />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('shows nothing extra once the check is passed', () => {
    render(<TurnstileBox check={checkIn({ status: 'solved', token: 'token-1' })} />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('shows why the check failed and tries again when asked', async () => {
    const check = checkIn({ status: 'failed', problem: 'The security check did not finish. Please try again.' })
    render(<TurnstileBox check={check} />)
    expect(screen.getByRole('alert')).toHaveTextContent('The security check did not finish. Please try again.')
    await userEvent.setup().click(screen.getByTestId('security-retry'))
    expect(check.retry).toHaveBeenCalledTimes(1)
  })
})
