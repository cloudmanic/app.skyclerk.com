//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useSearchParams } from 'react-router'
import { PillLink, TextLink } from '../../design/buttons'
import { Slip } from '../../design/groups'
import { PenWord } from '../../design/marks'
import { HandNote } from '../../design/pen'
import { PaywallLayout } from './PaywallLayout'
import { cameFromSettings } from './plans'

/**
 * Thanks the person after their card was taken, and leads back to where they came from.
 */
export function SuccessScreen() {
  const [params] = useSearchParams()
  const fromSettings = cameFromSettings(params)
  return (
    <PaywallLayout
      title="Account updated"
      headline="Thank you!"
      noWaysOut
      hero={
        <HandNote turn={-1.5} className="mt-3 block">
          the books are open
        </HandNote>
      }
      bottom={
        fromSettings ? (
          <PillLink to="/settings/billing" variant="main" size="big" data-testid="success-settings">
            Back to settings
          </PillLink>
        ) : (
          <PillLink to="/" variant="main" size="big" data-testid="success-home">
            Go to my account
          </PillLink>
        )
      }
    >
      <Slip>
        <div role="status" className="flex flex-col items-start gap-2.5" data-testid="success-note">
          <PenWord tone="green" lands>
            Done
          </PenWord>
          <p className="t-name text-ink">Account updated</p>
          <p className="t-body text-ink2">Thank you for continuing to use Skyclerk!</p>
          {fromSettings && (
            <TextLink to="/" arrow data-testid="success-home">
              Go to my account
            </TextLink>
          )}
        </div>
      </Slip>
    </PaywallLayout>
  )
}
