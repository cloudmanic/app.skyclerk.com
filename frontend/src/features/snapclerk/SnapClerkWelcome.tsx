//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { TextLink } from '../../design/buttons'
import { Columns, Slip } from '../../design/groups'
import { Avatar, MoneyText } from '../../design/marks'
import { PenArrow } from '../../design/pen'
import { DrawnReceipt } from './DrawnReceipt'
import { Steps } from './HowItWorks'

/** Where the phone apps are. */
export const APP_STORE_URL = 'https://apps.apple.com/us/app/skyclerk-bookkeeping-and-accounting/id483718116'
export const GOOGLE_PLAY_URL = 'https://play.google.com/store/apps/details?id=com.cloudmanic.skyclerk'

/**
 * A paper receipt turning into a ledger entry.
 */
function Picture() {
  return (
    <div className="flex min-w-0 items-center gap-2.5" aria-hidden="true">
      <DrawnReceipt />
      <PenArrow width={46} height={34} from={[0.05, 0.75]} bend={[0.45, 0.1]} to={[0.92, 0.6]} />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-[7px]">
        <Avatar name="Bluebird Coffee" />
        <span className="t-name max-w-full truncate text-ink">Bluebird Coffee</span>
        <span className="t-meta text-ink2">Meals</span>
        <MoneyText amount={-14.75} />
      </div>
    </div>
  )
}

/**
 * What Snap!Clerk does, for a business that has not sent a receipt yet.
 */
export function SnapClerkWelcome() {
  return (
    <div className="w-full" data-testid="snapclerk-welcome">
      <Columns>
        <div className="flex min-w-0 flex-col gap-[18px]">
          <Picture />
          <div className="flex flex-col gap-1.5">
            <h2 className="t-headline text-ink">Receipts in, bookkeeping done.</h2>
            <p className="t-body text-ink2">Skip the typing. You snap, we file.</p>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-[26px]">
          <Steps />
          <Slip label="On the go">
            <p className="t-body">Get the phone app and snap receipts wherever you are.</p>
            <p className="flex flex-wrap gap-x-5">
              <TextLink to={APP_STORE_URL} target="_blank" rel="noopener noreferrer" data-testid="app-store">
                App Store
              </TextLink>
              <TextLink to={GOOGLE_PLAY_URL} target="_blank" rel="noopener noreferrer" data-testid="google-play">
                Google Play
              </TextLink>
            </p>
          </Slip>
        </div>
      </Columns>
    </div>
  )
}
