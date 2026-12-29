//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { TextButton } from '../../design/buttons'
import { Spinner } from '../../design/states'
import type { TurnstileCheck } from './useTurnstile'

interface TurnstileBoxProps {
  /** The check from `useTurnstile`. */
  check: TurnstileCheck
}

/**
 * The place on a form where the security check is drawn, with its waiting and failed states.
 * Put it just above the button that sends the form.
 */
export function TurnstileBox({ check }: TurnstileBoxProps) {
  return (
    <div className="flex flex-col gap-2" data-testid="security-check" data-status={check.status}>
      {/* The check is 65px high, so the space is kept from the start and the form does not jump when it arrives. */}
      <div className="relative min-h-[65px]">
        {/* Cloudflare draws inside this element, so it must stay empty and stay mounted. */}
        <div ref={check.mount} />
        {check.status === 'loading' && (
          <div className="absolute inset-0 flex items-center justify-center border border-rule bg-sheet">
            <Spinner size={8} label="Loading the security check" />
          </div>
        )}
      </div>
      {check.status === 'failed' && (
        <div role="alert" className="flex flex-col items-start">
          <p className="t-body-strong text-out">{check.problem}</p>
          <TextButton onClick={check.retry} data-testid="security-retry">
            Try again
          </TextButton>
        </div>
      )}
    </div>
  )
}
