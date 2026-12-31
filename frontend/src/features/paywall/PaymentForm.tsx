//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { saveStripeToken } from '../../api/billing'
import { useRefresh } from '../../api/core'
import { Pill, TextLink } from '../../design/buttons'
import { FormError } from '../../design/states'
import { errorMessage, GENERIC_ERROR } from '../../lib/api'
import { PLANS, type PlanName } from '../../lib/config'
import { CardFields } from './CardFields'
import { PlanHero } from './parts'
import { PaywallLayout } from './PaywallLayout'
import { planPeriod, planPrice, plansPath, successPath } from './plans'
import { CARD_PROBLEM, useCardFields } from './useCardFields'

interface PaymentFormProps {
  /** The plan the card pays for. */
  plan: PlanName
  /** True when the plan is already running and only its card is replaced, so no plan is promised or changed. */
  updatesCard: boolean
  /** True when the person came from the billing settings, which is where Back returns to. */
  fromSettings: boolean
  /** Leaves out the ways to sign out or close the account, where nothing is due. */
  noWaysOut: boolean
}

/**
 * Writes the headline and the sentence under the price for a card form.
 */
export function paymentWords(plan: PlanName, updatesCard: boolean): { headline: string; detail: string } {
  const price = planPrice(plan)
  if (updatesCard) {
    return { headline: 'A new card for your plan.', detail: `This card replaces the one on file. Your ${plan} plan, ${price} ${planPeriod(plan)}, carries on with it.` }
  }
  return {
    headline: `You picked the ${plan.toLowerCase()} plan.`,
    detail: `We’ll charge your card ${price} now and ${price} ${plan === 'Yearly' ? 'each year' : 'every month'} after that. If you ever change your mind you can cancel any time, no questions asked.`,
  }
}

/**
 * The card form. Stripe turns the card into a one-time token, and the server gets only that token and the plan.
 */
export function PaymentForm({ plan, updatesCard, fromSettings, noWaysOut }: PaymentFormProps) {
  const navigate = useNavigate()
  const refresh = useRefresh()
  const card = useCardFields()
  const [busy, setBusy] = useState(false)
  // Two presses in a row must not charge the card twice, and a state would be too late to stop the second.
  const sending = useRef(false)
  const [problem, setProblem] = useState('')
  const words = paymentWords(plan, updatesCard)

  /** Hands the card to Stripe and the token to the server. Returns what went wrong, or null when the card was taken. */
  async function charge(): Promise<string | null> {
    const result = await card.createToken()
    if (result.error !== undefined) return result.error
    try {
      await saveStripeToken(result.token, plan)
      return null
    } catch (error) {
      // A bank's reason is shown as the server passed it on. Without one, the words say whom to ask.
      const said = errorMessage(error, CARD_PROBLEM)
      return said === GENERIC_ERROR ? CARD_PROBLEM : said
    }
  }

  /** Sends the form once, and goes on to the thank-you screen when the card was taken. */
  async function submit() {
    if (sending.current || card.status !== 'ready') return
    sending.current = true
    setBusy(true)
    setProblem('')
    const failed = await charge()
    if (failed) {
      setProblem(failed)
      setBusy(false)
      sending.current = false
      return
    }
    // Every screen that shows the plan must see that it is paid for now.
    void refresh('billing')
    void navigate(successPath(fromSettings), { replace: true })
  }

  return (
    <PaywallLayout
      title="Payment"
      headline={words.headline}
      back={fromSettings ? '/settings/billing' : plansPath(false, plan)}
      backLabel={fromSettings ? 'Settings' : 'Plans'}
      noWaysOut={noWaysOut}
      onSubmit={() => void submit()}
      hero={<PlanHero plan={plan}>{words.detail}</PlanHero>}
      bottom={
        <Pill type="submit" variant="main" size="big" fills busy={busy} disabled={card.status !== 'ready'} data-testid="payment-submit">
          {updatesCard ? 'Save this card' : `Pay ${planPrice(plan)}`}
        </Pill>
      }
    >
      <div className="flex flex-col gap-4">
        <CardFields card={card} />
        <FormError>{problem}</FormError>
        {!updatesCard && (
          <TextLink to={plansPath(fromSettings, plan)} className="self-start" data-testid="payment-other-plan">
            Choose another plan
          </TextLink>
        )}
      </div>
      <p className="t-small text-ink2" data-testid="payment-terms">
        {updatesCard
          ? 'Nothing is charged for changing the card. It is used the next time your plan is due.'
          : `Charged in US dollars: $${PLANS[plan].price} today, then again every ${PLANS[plan].per} until you cancel.`}
      </p>
    </PaywallLayout>
  )
}
