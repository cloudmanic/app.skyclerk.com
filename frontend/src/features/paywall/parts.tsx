//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { ReactNode } from 'react'
import { RowGroup, Slip } from '../../design/groups'
import { Figure, PenWord } from '../../design/marks'
import { Looped, PenSign } from '../../design/pen'
import { ROW_PRESS } from '../../design/rows'
import { config, SNAPCLERK_MONTHLY_LIMIT, type PlanName } from '../../lib/config'
import { cx } from '../../lib/cx'
import { planPeriod, planPrice, yearlySaving } from './plans'

interface PlanHeroProps {
  plan: PlanName
  /** The words under the price. */
  children?: ReactNode
}

/**
 * A plan's price under the highlighter, with what it is charged for, for the hero of a paywall screen.
 */
export function PlanHero({ plan, children }: PlanHeroProps) {
  const saving = plan === 'Yearly' ? yearlySaving() : null
  return (
    <div className="mt-4 flex flex-col items-start gap-2.5" data-testid="plan-hero">
      <Figure text={planPrice(plan)} size={74} />
      <p className="t-verb text-ink">
        {plan === 'Yearly' ? 'A year' : 'A month'}
        {saving ? ` · save ${saving}%` : ''}
      </p>
      {children && <p className="t-body text-ink2">{children}</p>}
    </div>
  )
}

interface PlanRowProps {
  plan: PlanName
  isOn: boolean
  onChoose: () => void
}

/**
 * One plan to choose, as a line of a form. The chosen one's name is circled in pen.
 */
export function PlanRow({ plan, isOn, onChoose }: PlanRowProps) {
  const saving = plan === 'Yearly' ? yearlySaving() : null
  return (
    <button type="button" role="radio" aria-checked={isOn} onClick={onChoose} className={cx(ROW_PRESS, 'flex min-h-[72px] items-center gap-3.5 py-2.5')} data-testid={`plan-${plan}`}>
      <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
        {/* The padding is the loop's room. The negative margin keeps the word on the page's left edge. */}
        <Looped on={isOn} className="t-card-title -ml-3 px-3 py-[5px] text-ink">
          {plan}
        </Looped>
        {saving && <PenWord tone="blue">Best deal · save {saving}%</PenWord>}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-px whitespace-nowrap">
        <span className="t-money-big text-ink">{planPrice(plan)}</span>
        <span className="t-label text-ink2">{planPeriod(plan)}</span>
      </span>
    </button>
  )
}

/** What a plan includes: how much, of what. */
const FEATURES: Array<{ amount: string; what: string }> = [
  { amount: 'Unlimited', what: 'transactions' },
  { amount: 'Unlimited', what: 'contacts' },
  { amount: 'Unlimited', what: 'storage' },
  { amount: String(SNAPCLERK_MONTHLY_LIMIT), what: 'Snap!Clerks a month' },
]

/**
 * What a subscription includes, ticked off line by line.
 */
export function PaywallFeatures() {
  return (
    <RowGroup title="What you get">
      {FEATURES.map((feature) => (
        <p key={feature.what} className="t-body flex min-h-[46px] items-center gap-3 py-2 text-ink">
          <PenSign kind="tick" color="var(--money-in)" size={20} />
          <span>
            <strong className="font-bold">{feature.amount}</strong> {feature.what}
          </span>
        </p>
      ))}
    </RowGroup>
  )
}

/** The questions people ask before paying. */
const QUESTIONS: Array<{ ask: string; answer: string }> = [
  {
    ask: 'Can I keep using the free account?',
    answer:
      'We offer a free trial because we believe you will see that Skyclerk is a valuable tool for your accounting and bookkeeping. After 15 days you need to move to the paid account.',
  },
  { ask: 'What if I change my mind?', answer: 'You can cancel any time. We also offer a generous refund for annual accounts. We want you to be happy!' },
  {
    ask: 'Will you keep making updates and enhancements to the application?',
    answer: 'Of course! Skyclerk gets better and better every day. All upgrades are included in your subscription fee.',
  },
]

/**
 * The questions people ask before paying, with where to send the ones that are not answered here.
 */
export function PaywallQuestions() {
  return (
    <RowGroup title="Have questions? We have answers!">
      {QUESTIONS.map((question) => (
        <div key={question.ask} className="py-3">
          <h3 className="t-mini text-ink">{question.ask}</h3>
          <p className="t-small mt-1 text-ink2">{question.answer}</p>
        </div>
      ))}
      <div className="py-3">
        <h3 className="t-mini text-ink">Still have questions? Feel free to reach out!</h3>
        <a href={`mailto:${config.supportEmail}`} className="inline-flex min-h-11 items-center text-[14px] font-semibold text-pen hover:opacity-70" data-testid="paywall-support">
          {config.supportEmail}
        </a>
      </div>
    </RowGroup>
  )
}

interface OwnerOnlyNoteProps {
  /** The name of the business that needs paying for. */
  business: string
}

/**
 * Tells a member who does not own the business that paying is the owner's to do, in place of a form the
 * server would refuse.
 */
export function OwnerOnlyNote({ business }: OwnerOnlyNoteProps) {
  return (
    <Slip label="Only the owner can pay">
      <p className="t-body text-ink" data-testid="owner-only">
        Only the owner of <strong className="font-semibold">{business}</strong> can choose a plan and pay for it. Ask them to sign in to Skyclerk and do so, and its books open again for everyone.
      </p>
    </Slip>
  )
}
