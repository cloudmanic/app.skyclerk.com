//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useEffect, useState } from 'react'
import { repriceProject, type RepriceInput, type RepriceResult } from '../../api/projects'
import { Toggle } from '../../design/choices'
import { DateField } from '../../design/fields'
import { Slip } from '../../design/groups'
import { cx } from '../../lib/cx'
import { formatDateBrief, parseDay } from '../../lib/dates'
import { useCents } from '../../lib/money'
import { plural } from '../../lib/text'
import { canCount, ratesOf } from './projectDraft'
import type { ProjectForm } from './useProjectForm'

/** How long the count waits after the last change, in milliseconds. */
export const COUNT_DELAY = 400

/** What somebody chose about older time. */
export interface RepriceChoice {
  isOn: boolean
  /** The first day that changes. Blank is all time that is not billed. */
  from: string
}

interface RepriceFieldsProps {
  form: ProjectForm
  projectId: number
  choice: RepriceChoice
  onChange: (choice: RepriceChoice) => void
  className?: string
}

/**
 * Offers to give older time the new rate too, and tells what that would do. An entry keeps the rate it was made with,
 * so without this a new rate counts for new time only.
 */
export function RepriceFields({ form, projectId, choice, onChange, className }: RepriceFieldsProps) {
  const { draft, unreadable } = form
  const answer = useCount(projectId, choice.isOn && canCount(draft, unreadable) ? { from: choice.from, preview: true, ...ratesOf(draft) } : null)
  return (
    <Slip className={cx('!py-0', className)}>
      <Toggle label="Also change time you have not billed yet" checked={choice.isOn} onChange={(isOn) => onChange({ ...choice, isOn })} />
      {choice.isOn && (
        <>
          <div className="border-t border-rule">
            <DateField label="From" value={choice.from} onChange={(from) => onChange({ ...choice, from })} placeholder="The beginning" canBeBlank />
          </div>
          <div role="status" className="border-t border-rule py-3 empty:hidden">
            {answer && <Answer answer={answer} from={choice.from} hasAmount={draft.type !== 'fixed_fee'} />}
          </div>
        </>
      )}
    </Slip>
  )
}

/** What is known about the time that would change. */
type CountAnswer = RepriceResult | 'counting' | 'failed'

/**
 * Asks the server what a change would do, a moment after the last key. An answer is only shown for the question it
 * belongs to, because a slow one can come after the next question. Without a question there is no answer.
 */
function useCount(projectId: number, question: RepriceInput | null): CountAnswer | null {
  const asked = question && JSON.stringify(question)
  const [known, setKnown] = useState<{ asked: string; answer: RepriceResult | 'failed' } | null>(null)

  useEffect(() => {
    if (!asked) return
    let isWanted = true
    const timer = window.setTimeout(() => {
      repriceProject(projectId, JSON.parse(asked) as RepriceInput).then(
        (answer) => isWanted && setKnown({ asked, answer }),
        () => isWanted && setKnown({ asked, answer: 'failed' }),
      )
    }, COUNT_DELAY)
    return () => {
      isWanted = false
      window.clearTimeout(timer)
    }
  }, [projectId, asked])

  if (!asked) return null
  return known?.asked === asked ? known.answer : 'counting'
}

/**
 * Says how much time would change and what that is worth. What a fixed fee costs does not follow from its hours, so
 * there the amount is left out.
 */
function Answer({ answer, from, hasAmount }: { answer: CountAnswer; from: string; hasAmount: boolean }) {
  const cents = useCents()
  if (answer === 'counting') return <p className="t-body-strong text-ink2">Counting…</p>
  if (answer === 'failed') return <p className="t-body-strong text-ink">We could not count them. You can still save.</p>
  const { entries, difference_cents: difference, skipped } = answer
  const count = plural(entries, 'entry', 'entries')
  const day = parseDay(from)
  const stays = [skipped.invoiced > 0 && (skipped.invoiced === 1 ? '1 on an invoice stays as it is.' : `${skipped.invoiced.toLocaleString('en-US')} on invoices stay as they are.`), skipped.locked > 0 && `${plural(skipped.locked, 'locked entry stays as it is', 'locked entries stay as they are')}.`]
  return (
    <>
      <p className="t-body-strong text-ink">
        {entries === 0 ? (
          `No unbilled time to change${day ? ` since ${formatDateBrief(day)}` : ''}.`
        ) : !hasAmount ? (
          count
        ) : difference === 0 ? (
          `${count}, no change in value`
        ) : (
          <>
            {count}, <span className={difference > 0 ? 'text-in' : 'text-out'}>{cents(difference, { sign: 'both' })}</span>
          </>
        )}
      </p>
      {stays.some(Boolean) && <p className="t-meta mt-1 text-ink2">{stays.filter(Boolean).join(' ')}</p>}
    </>
  )
}
