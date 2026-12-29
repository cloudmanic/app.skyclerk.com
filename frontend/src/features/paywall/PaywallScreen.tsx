//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useBilling } from '../../api/billing'
import { useAccount } from '../../api/core'
import { PillLink, TextLink } from '../../design/buttons'
import { Slip } from '../../design/groups'
import { PenWord } from '../../design/marks'
import { LoadingState } from '../../design/states'
import { decodeEntities } from '../../lib/text'
import { OwnerOnlyNote, PaywallFeatures } from './parts'
import { PaywallLayout } from './PaywallLayout'
import { isInGoodStanding, paymentPath, paywallStep, pitchFor, plansPath, runningPlan, standingOf } from './plans'

/**
 * The wall a business meets when its free trial has ended or its payment has failed. It says which of the
 * two it is, and leads to the plans or to the card form. A business with nothing due is shown the way back.
 */
export function PaywallScreen() {
  const { account, isOwner } = useAccount()
  const billing = useBilling()
  const standing = standingOf(billing.data)
  const pitch = pitchFor(billing.data)
  const running = runningPlan(billing.data)
  const business = decodeEntities(account?.name)

  if (billing.isPending) {
    return (
      <PaywallLayout title="Subscribe" headline="One moment.">
        <LoadingState text="Checking your plan…" />
      </PaywallLayout>
    )
  }

  if (isInGoodStanding(standing)) {
    return (
      <PaywallLayout
        title="Subscribe"
        headline={pitch.headline}
        noWaysOut
        bottom={
          <PillLink to="/" variant="main" size="big" data-testid="paywall-home">
            Back to Skyclerk
          </PillLink>
        }
      >
        <Slip>
          <div className="flex flex-col items-start gap-2.5" data-testid="paywall-fine">
            <PenWord tone="green">Nothing is due</PenWord>
            <p className="t-name text-ink">{business} is open.</p>
            <p className="t-body text-ink2">{isOwner ? pitch.detail : pitch.fact}</p>
            {standing === 'trial' && isOwner && (
              <TextLink to={plansPath(false)} arrow data-testid="paywall-plans">
                See the plans
              </TextLink>
            )}
          </div>
        </Slip>
      </PaywallLayout>
    )
  }

  const fixesCard = paywallStep(billing.data) === 'card' && running
  return (
    <PaywallLayout
      title="Subscribe"
      headline={pitch.headline}
      hero={
        <p className="t-body mt-3 text-ink2" data-testid="paywall-detail">
          {isOwner ? pitch.detail : pitch.fact}
        </p>
      }
      bottom={
        isOwner ? (
          fixesCard ? (
            <PillLink to={paymentPath(running, false)} variant="main" size="big" data-testid="paywall-card">
              Update my card
            </PillLink>
          ) : (
            <PillLink to={plansPath(false)} variant="main" size="big" data-testid="paywall-plans">
              Choose a plan
            </PillLink>
          )
        ) : (
          <PillLink to={plansPath(false)} size="big" data-testid="paywall-plans">
            See the plans
          </PillLink>
        )
      }
    >
      <div className="flex flex-col gap-2">
        <h2 className="t-headline text-ink">{standing === 'delinquent' ? 'Your books are safe.' : 'Has Skyclerk changed the way you do bookkeeping?'}</h2>
        <p className="t-body text-ink2">
          {standing === 'delinquent' ? 'Nothing was deleted. Everything opens again as soon as a card works.' : 'Everything you entered is still here. It opens again as soon as a plan is picked.'}
        </p>
      </div>
      {!isOwner && <OwnerOnlyNote business={business} />}
      <PaywallFeatures />
    </PaywallLayout>
  )
}
