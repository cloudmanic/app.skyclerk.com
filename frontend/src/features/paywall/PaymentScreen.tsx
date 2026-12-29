//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { ReactNode } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import { useBilling } from '../../api/billing'
import { useAccount } from '../../api/core'
import { PillLink } from '../../design/buttons'
import { Slip } from '../../design/groups'
import { LoadingState } from '../../design/states'
import { decodeEntities } from '../../lib/text'
import { OwnerOnlyNote, PlanHero } from './parts'
import { PaymentForm } from './PaymentForm'
import { PaywallLayout } from './PaywallLayout'
import { cameFromSettings, isInGoodStanding, plansPath, readPlan, runningPlan, standingOf } from './plans'

/**
 * The step where a plan is paid for by card. It decides whether a card may be taken at all: the address
 * must name a plan, the person must own the business, and the business must not be paid for some other way.
 */
export function PaymentScreen() {
  const [params] = useSearchParams()
  const { account, isOwner } = useAccount()
  const billing = useBilling()
  const fromSettings = cameFromSettings(params)
  const asked = readPlan(params.get('plan'))

  // Without a plan the server would quietly charge the monthly price, so the person picks one first.
  if (!asked) return <Navigate to={plansPath(fromSettings)} replace />

  const standing = standingOf(billing.data)
  const running = runningPlan(billing.data)
  // A new card does not change a running plan, so the plan that runs is the one the form is about.
  const plan = running ?? asked
  const fine = isInGoodStanding(standing)

  /** Draws the screen around something that stands in place of the card form. */
  function instead(content: ReactNode, bottom?: ReactNode) {
    return (
      <PaywallLayout
        title="Payment"
        headline={`The ${plan.toLowerCase()} plan.`}
        back={fromSettings ? '/settings/billing' : plansPath(false, plan)}
        backLabel={fromSettings ? 'Settings' : 'Plans'}
        noWaysOut={fine}
        hero={<PlanHero plan={plan} />}
        bottom={bottom}
      >
        {content}
      </PaywallLayout>
    )
  }

  if (billing.isPending) return instead(<LoadingState text="Checking your plan…" />)

  if (!isOwner) return instead(<OwnerOnlyNote business={decodeEntities(account?.name)} />)

  // A plan that is paid for outside Stripe, as through the App Store, would be paid twice with a card here.
  if (standing === 'active' && !running) {
    return instead(
      <Slip label="Nothing is due">
        <p className="t-body text-ink" data-testid="payment-paid">
          This business is already paid for{billing.data?.payment_processor.startsWith('Apple') ? ' through the App Store' : ''}. A card here would pay for it a second time.
        </p>
      </Slip>,
      <PillLink to={fromSettings ? '/settings/billing' : '/'} variant="main" size="big" data-testid="payment-home">
        {fromSettings ? 'Back to settings' : 'Back to Skyclerk'}
      </PillLink>,
    )
  }

  return <PaymentForm plan={plan} updatesCard={Boolean(running)} fromSettings={fromSettings} noWaysOut={fine} />
}
