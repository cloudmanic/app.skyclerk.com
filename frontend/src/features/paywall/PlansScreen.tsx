//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useSearchParams } from 'react-router'
import { useBilling } from '../../api/billing'
import { useAccount } from '../../api/core'
import { PillLink, TextLink } from '../../design/buttons'
import { Columns, RowGroup, Slip } from '../../design/groups'
import type { PlanName } from '../../lib/config'
import { decodeEntities } from '../../lib/text'
import { OwnerOnlyNote, PaywallFeatures, PaywallQuestions, PlanHero, PlanRow } from './parts'
import { PaywallLayout } from './PaywallLayout'
import { cameFromSettings, DEFAULT_PLAN, isInGoodStanding, paymentPath, paywallStep, PLAN_ORDER, planPeriod, planPrice, readPlan, runningPlan, standingOf } from './plans'

/**
 * The plans and what they cost, with what a plan includes and the questions people ask. The chosen plan
 * lives in the address, so the card form can lead back here with it still chosen.
 */
export function PlansScreen() {
  const [params, setParams] = useSearchParams()
  const { account, isOwner } = useAccount()
  const billing = useBilling()
  const fromSettings = cameFromSettings(params)
  const plan = readPlan(params.get('plan')) ?? DEFAULT_PLAN
  const step = paywallStep(billing.data)
  const running = runningPlan(billing.data)
  const home = fromSettings ? '/settings/billing' : '/'

  /** Chooses a plan without adding a step to the browser's history. */
  function choose(next: PlanName) {
    setParams(
      (was) => {
        const now = new URLSearchParams(was)
        now.set('plan', next)
        return now
      },
      { replace: true },
    )
  }

  let bottom = null
  if (step === 'none') {
    bottom = (
      <PillLink to={home} variant="main" size="big" data-testid="plans-home">
        {fromSettings ? 'Back to settings' : 'Back to Skyclerk'}
      </PillLink>
    )
  } else if (isOwner && step === 'card' && running) {
    bottom = (
      <PillLink to={paymentPath(running, fromSettings)} variant="main" size="big" data-testid="plans-card">
        Update my card
      </PillLink>
    )
  } else if (isOwner) {
    bottom = (
      <PillLink to={paymentPath(plan, fromSettings)} variant="main" size="big" data-testid="plans-continue">
        Choose {plan}
      </PillLink>
    )
  }

  return (
    <PaywallLayout
      title="Plans"
      headline="One price, everything included."
      back={fromSettings ? '/settings/billing' : '/paywall'}
      backLabel={fromSettings ? 'Settings' : 'Back'}
      noWaysOut={isInGoodStanding(standingOf(billing.data))}
      hero={<PlanHero plan={plan}>Pick the plan that suits you. You can cancel any time.</PlanHero>}
      bottom={bottom}
    >
      {step === 'none' && (
        <Slip label="Nothing is due">
          <p className="t-body text-ink" data-testid="plans-paid">
            {running ? `This business is on the ${running} plan. You can change the plan or the card in the billing settings.` : 'This business is already paid for.'}
          </p>
          <TextLink to="/settings/billing" arrow>
            Billing settings
          </TextLink>
        </Slip>
      )}
      {step === 'card' && running && (
        <Slip label="Your plan is still running">
          <p className="t-body text-ink" data-testid="plans-running">
            This business is on the {running} plan, and it needs a card that works. You can change the plan in the billing settings afterwards.
          </p>
        </Slip>
      )}
      {!isOwner && <OwnerOnlyNote business={decodeEntities(account?.name)} />}
      <div className="flex flex-col gap-3">
        <div role="radiogroup" aria-label="Choose a plan">
          <RowGroup title="Choose a plan">
            {PLAN_ORDER.map((option) => (
              <PlanRow key={option} plan={option} isOn={option === plan} onChoose={() => choose(option)} />
            ))}
          </RowGroup>
        </div>
        <p className="t-small text-ink2" data-testid="plans-terms">
          {planPrice(plan)} {planPeriod(plan)}, charged to your card in US dollars. It renews every {plan === 'Yearly' ? 'year' : 'month'} until you cancel.
        </p>
      </div>
      <Columns>
        <PaywallFeatures />
        <PaywallQuestions />
      </Columns>
    </PaywallLayout>
  )
}
