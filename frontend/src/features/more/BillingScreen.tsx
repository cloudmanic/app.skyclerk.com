//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { CreditCard } from 'lucide-react'
import { changeSubscription, useBilling, useBillingHistory } from '../../api/billing'
import { useAccount, useRefresh } from '../../api/core'
import type { Billing, BillingInvoice } from '../../api/types'
import { Pill, PillLink, TextButton } from '../../design/buttons'
import { Columns, RowGroup } from '../../design/groups'
import { PenWord } from '../../design/marks'
import { useOverlay } from '../../design/overlays'
import { Marked } from '../../design/pen'
import { InfoRow, ListRow } from '../../design/rows'
import { Screen } from '../../design/screen'
import { ErrorState, LoadingState } from '../../design/states'
import { errorMessage } from '../../lib/api'
import { formatDate, parseMoment } from '../../lib/dates'
import { explain } from './accountActions'
import { dollars, otherPlan, planPrice, summarizeBilling, type BillingSummary } from './billingSummary'
import { LooseText, OwnerOnly } from './parts'

const PLANS_LINK = '/paywall/plans?back=settings'

/**
 * Builds the link to the card form for a plan.
 */
function cardLink(summary: BillingSummary): string {
  return `/paywall/payment?plan=${summary.plan ?? 'Monthly'}&back=settings`
}

/**
 * The subscription: where it stands, the plan, the card and the payments so far. Only the owner sees it.
 */
export function BillingScreen() {
  const { me, isOwner } = useAccount()
  const billing = useBilling({ enabled: isOwner })

  if (me && !isOwner) {
    return (
      <Screen title="Billing" back="/more">
        <OwnerOnly message="The owner of this account looks after the subscription." />
      </Screen>
    )
  }
  if (!billing.data) {
    return (
      <Screen title="Billing" back="/more">
        {billing.isError ? <ErrorState message={errorMessage(billing.error, 'We could not load your subscription. Please try again.')} onRetry={() => void billing.refetch()} /> : <LoadingState text="Loading your subscription…" />}
      </Screen>
    )
  }
  return <BillingDetails billing={billing.data} />
}

/**
 * The subscription once it has loaded.
 */
function BillingDetails({ billing }: { billing: Billing }) {
  const overlay = useOverlay()
  const refresh = useRefresh()
  const summary = summarizeBilling(billing)
  const { action, plan } = summary

  /** Moves the subscription to the other plan after saying what it will cost. */
  async function switchPlan() {
    if (!plan) return
    const next = otherPlan(plan)
    const sure = await overlay.confirm({
      title: `Switch to the ${next} plan?`,
      message: `You will pay ${planPrice(next)} in place of ${planPrice(plan)}. Your card on file is charged.`,
      confirm: `Switch to ${next}`,
    })
    if (!sure) return
    try {
      await overlay.busy('Switching…', changeSubscription(next))
    } catch (error) {
      await explain(overlay, error)
      return
    }
    await refresh('billing')
    overlay.toast(`You’re on the ${next} plan.`)
  }

  return (
    <Screen
      title="Billing"
      headline={summary.sentence}
      width="wide"
      back="/more"
      hero={<BillingHero summary={summary} />}
      bottom={
        action === 'plans' ? (
          <PillLink to={PLANS_LINK} variant="main" size="big" data-testid="subscribe">
            {summary.state === 'trial' ? 'Subscribe' : 'Pick a plan'}
          </PillLink>
        ) : action === 'card' ? (
          <PillLink to={cardLink(summary)} variant="main" size="big" icon={<CreditCard size={19} strokeWidth={2.5} aria-hidden="true" />} data-testid="update-card">
            Update card
          </PillLink>
        ) : undefined
      }
    >
      <Columns>
        <div className="flex flex-col gap-[26px]">
          {summary.processor === 'apple' && (
            <RowGroup title="Your plan" trailing={<PenWord tone="blue">via Apple</PenWord>}>
              <dl>
                <InfoRow label="Plan">{plan ? `${plan}, ${planPrice(plan)}` : 'Skyclerk'}</InfoRow>
              </dl>
              <dl>
                <InfoRow label="Paid with">Your Apple account</InfoRow>
              </dl>
              <LooseText className="py-3">
                <span data-testid="apple-note">You subscribed in the iPhone app, so Apple bills you. Change or cancel the subscription in the Settings of your iPhone, under your name, then Subscriptions.</span>
              </LooseText>
            </RowGroup>
          )}
          {summary.processor === 'stripe' && action !== 'plans' && (
            <RowGroup title="Your plan">
              <dl>
                <InfoRow label="Plan">{plan ? `${plan}, ${planPrice(plan)}` : billing.subscription}</InfoRow>
              </dl>
              {summary.nextPayment && (
                <dl>
                  <InfoRow label="Next bill">{formatDate(summary.nextPayment)}</InfoRow>
                </dl>
              )}
              <dl>
                <InfoRow label="Card" placeholder="No card on file">
                  {summary.card ? `${summary.card}${billing.card_exp_month && billing.card_exp_year ? `, expires ${String(billing.card_exp_month).padStart(2, '0')}/${billing.card_exp_year}` : ''}` : undefined}
                </InfoRow>
              </dl>
              {action === 'manage' && (
                <div className="flex flex-wrap gap-2.5 py-3.5">
                  {plan && (
                    <Pill size="small" onClick={() => void switchPlan()} data-testid="switch-plan">
                      Switch to {otherPlan(plan)}, {planPrice(otherPlan(plan))}
                    </Pill>
                  )}
                  <PillLink to={cardLink(summary)} size="small" data-testid="update-card">
                    Update card
                  </PillLink>
                </div>
              )}
            </RowGroup>
          )}
          {action === 'plans' && (
            <RowGroup title="The plans">
              <ListRow title="Monthly" subtitle="Pay as you go" trailing={<span className="t-body-strong text-ink">{planPrice('Monthly')}</span>} />
              <ListRow title="Yearly" subtitle="Two months free" trailing={<span className="t-body-strong text-ink">{planPrice('Yearly')}</span>} />
            </RowGroup>
          )}
        </div>
        <PaymentHistory />
      </Columns>
    </Screen>
  )
}

/**
 * What stands under the headline: the days a trial has left, or what is wrong and what to do about it.
 */
function BillingHero({ summary }: { summary: BillingSummary }) {
  if (summary.trouble) {
    return (
      <p className="t-body max-w-prose pt-2 text-ink2" data-testid="billing-trouble">
        {summary.trouble.text}
      </p>
    )
  }
  if (summary.state !== 'trial') return null
  return (
    <p className="t-body flex flex-wrap items-baseline gap-x-2.5 gap-y-1 pt-2.5 text-ink2" data-testid="trial-left">
      <span className="t-name text-on-sun">
        <Marked outset={6}>{summary.shortStatus}</Marked>
      </span>
      {summary.trialEnds && <span>Free until {formatDate(summary.trialEnds)}. No card needed until then.</span>}
    </p>
  )
}

/**
 * The payments so far. It loads apart from the subscription, so a failure here leaves the rest of the screen standing.
 */
function PaymentHistory() {
  const history = useBillingHistory()
  const invoices = history.data ? [...history.data].sort((a, b) => (parseMoment(b.date)?.getTime() ?? 0) - (parseMoment(a.date)?.getTime() ?? 0)) : null
  return (
    <RowGroup title="Payments" detail={invoices && invoices.length > 0 ? String(invoices.length) : undefined}>
      {history.isError ? (
        <div className="flex flex-wrap items-center gap-3 py-3.5" data-testid="history-error">
          <span className="t-small text-ink2">We could not load your payments.</span>
          <TextButton onClick={() => void history.refetch()}>Try again</TextButton>
        </div>
      ) : !invoices ? (
        <LoadingState text="Loading your payments…" className="!py-4" />
      ) : invoices.length === 0 ? (
        <p className="t-small py-3.5 text-ink2" data-testid="history-empty">
          No payments yet.
        </p>
      ) : (
        invoices.map((invoice, index) => <InvoiceRow key={`${invoice.transaction}-${index}`} invoice={invoice} />)
      )}
    </RowGroup>
  )
}

/**
 * One payment: when, how, how much, and the receipt when the server has one. Payments are always in US dollars.
 */
function InvoiceRow({ invoice }: { invoice: BillingInvoice }) {
  const date = parseMoment(invoice.date)
  return (
    <ListRow
      title={date ? formatDate(date) : 'Payment'}
      subtitle={invoice.payment_method || undefined}
      trailing={
        <span className="flex flex-col items-end gap-0.5">
          <span className="t-body-strong text-ink">{invoice.amount === 0 ? 'Free' : dollars(invoice.amount)}</span>
          {invoice.invoice_url && (
            <a href={invoice.invoice_url} target="_blank" rel="noreferrer" className="t-small-strong text-pen underline underline-offset-2">
              Receipt<span className="sr-only"> for {date ? formatDate(date) : 'this payment'} (opens in a new tab)</span>
            </a>
          )}
        </span>
      }
    />
  )
}
